import type { Booth, BoothItem, OpsBookingView, OpsState } from "@/contracts/festival";
import { CART_UNLIMITED, priceFestivalCart, type CartResult, type CartTicket, type HeldEntry } from "@/lib/festival/cart";

/**
 * Open carts in the staff portal (F&B menu, counter sale, card fee) and what happens to them when
 * the server's prices move underneath.
 *
 * A cart stores only quantities plus `seen`: the unit price the operator was last SHOWN for each
 * thing in it. What is displayed and sent is always priced from the latest `OpsState`, so a cart can
 * never keep a price the server no longer has. `diffCart(seen, qty, fresh)` is run against every
 * new state (each poll and each 409 `stale_catalog`); while it returns changes the pay step is
 * blocked behind a "Prices changed" notice, and `settleCart` records the operator's confirmation.
 */

/** Anything with a price that can sit in a cart. `max` = how many can be taken right now (0 = not available). */
export interface PricedThing {
  id: string;
  name: string;
  price: number;
  max: number;
}
export type CartQty = Record<string, number>;
export type CartSeen = Record<string, { name: string; price: number }>;

export interface CartChange {
  id: string;
  name: string;
  /** `price` = costs something else now; `gone` = can't be bought any more; `limited` = fewer left than picked. */
  kind: "price" | "gone" | "limited";
  oldPrice: number;
  /** null when it is gone. */
  newPrice: number | null;
  oldQty: number;
  newQty: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** What changed for the things in the cart since the operator last saw their prices. Empty = nothing to confirm. */
export function diffCart(seen: CartSeen, qty: CartQty, fresh: PricedThing[]): CartChange[] {
  const byId = new Map(fresh.map((t) => [t.id, t]));
  const changes: CartChange[] = [];
  for (const [id, n] of Object.entries(qty)) {
    if (n <= 0) continue;
    const now = byId.get(id);
    const was = seen[id];
    const name = now?.name ?? was?.name ?? "Item";
    const oldPrice = was?.price ?? now?.price ?? 0;
    if (!now || now.max <= 0) changes.push({ id, name, kind: "gone", oldPrice, newPrice: null, oldQty: n, newQty: 0 });
    else if (was && was.price !== now.price) changes.push({ id, name, kind: "price", oldPrice, newPrice: now.price, oldQty: n, newQty: Math.min(n, now.max) });
    else if (n > now.max) changes.push({ id, name, kind: "limited", oldPrice, newPrice: now.price, oldQty: n, newQty: now.max });
  }
  return changes;
}

/** The cart as it stands against the latest prices: gone things dropped, quantities capped, `seen` brought up to date. */
export function settleCart(qty: CartQty, fresh: PricedThing[]): { qty: CartQty; seen: CartSeen } {
  const out: { qty: CartQty; seen: CartSeen } = { qty: {}, seen: {} };
  for (const t of fresh) {
    const n = Math.min(qty[t.id] ?? 0, t.max);
    if (n <= 0) continue;
    out.qty[t.id] = n;
    out.seen[t.id] = { name: t.name, price: t.price };
  }
  return out;
}

/** Set one quantity (capped to what is available) and note the price the operator is looking at. */
export function setCartQty(cart: { qty: CartQty; seen: CartSeen }, thing: PricedThing, n: number): { qty: CartQty; seen: CartSeen } {
  const qty = { ...cart.qty };
  const seen = { ...cart.seen };
  const capped = Math.max(0, Math.min(Math.floor(n), thing.max));
  if (capped <= 0) {
    delete qty[thing.id];
    delete seen[thing.id];
  } else {
    qty[thing.id] = capped;
    // Keep the price first shown while a change is waiting to be confirmed; otherwise record today's.
    if (!seen[thing.id]) seen[thing.id] = { name: thing.name, price: thing.price };
  }
  return { qty, seen };
}

export interface CartLineView { id: string; name: string; qty: number; unitPrice: number; amount: number }

/** Lines and total at the LATEST prices (never at `seen` prices). */
export function priceCart(qty: CartQty, fresh: PricedThing[]): { lines: CartLineView[]; total: number; count: number } {
  const lines: CartLineView[] = [];
  for (const t of fresh) {
    const n = Math.min(qty[t.id] ?? 0, t.max);
    if (n > 0) lines.push({ id: t.id, name: t.name, qty: n, unitPrice: t.price, amount: r2(n * t.price) });
  }
  return { lines, total: r2(lines.reduce((s, l) => s + l.amount, 0)), count: lines.reduce((s, l) => s + l.qty, 0) };
}

// ---------------------------------------------------------------------------
// Adapters from OpsState
// ---------------------------------------------------------------------------

export const MAX_MENU_QTY = 99;
export const MAX_SALE_QTY = 50;

export function menuThings(booth: (Booth & { items: BoothItem[] }) | null | undefined): PricedThing[] {
  if (!booth) return [];
  return [...booth.items].filter((i) => i.active).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)).map((i) => ({ id: i.id, name: i.name, price: i.price, max: MAX_MENU_QTY }));
}

const sessionLabel = (state: Pick<OpsState, "sessions">, sessionId: string | null) => (sessionId ? state.sessions.find((s) => s.id === sessionId)?.label ?? null : null);

export function saleThings(state: Pick<OpsState, "saleItems" | "sessions">): PricedThing[] {
  return state.saleItems.map((i) => {
    const day = sessionLabel(state, i.sessionId);
    return { id: i.ticketTypeId, name: day ? `${i.name} · ${day}` : i.name, price: i.price, max: Math.max(0, Math.min(i.remaining, MAX_SALE_QTY)) };
  });
}

/** `OpsSaleItem`s dressed as tickets so `priceFestivalCart` can apply the same rules the server does. */
export function saleTickets(state: Pick<OpsState, "saleItems" | "listing">): CartTicket[] {
  return state.saleItems.map((i) => ({
    id: i.ticketTypeId,
    listingId: state.listing.id,
    sessionId: i.sessionId,
    name: i.name,
    description: "",
    price: i.price,
    counterPrice: i.price,
    qty: i.remaining >= CART_UNLIMITED ? CART_UNLIMITED : Math.max(0, i.remaining),
    sold: 0,
    remaining: i.remaining,
    perOrderMax: MAX_SALE_QTY,
    isPass: i.kind === "pass",
    kind: i.kind,
    itemKey: i.itemKey,
    channel: "both",
    includes: i.includes,
  }));
}

/** Entry the scanned guest already holds, so an add-on for someone already inside isn't refused on screen. */
export function heldFromGuest(guest: Pick<OpsBookingView, "entries"> | null | undefined): HeldEntry {
  if (!guest) return { pass: false, entryDays: [] };
  const days = new Set<string>();
  let pass = false;
  for (const e of guest.entries) {
    if (e.sessionId) days.add(e.sessionId);
    else pass = true;
  }
  return { pass, entryDays: [...days] };
}

/** The counter-sale total and rule messages, exactly as `priceFestivalCart` gives them for channel `counter`. */
export function priceSale(state: Pick<OpsState, "saleItems" | "sessions" | "listing" | "dayEndsMins">, qty: CartQty, guest: Pick<OpsBookingView, "entries"> | null | undefined, now: Date): CartResult {
  const selection = Object.entries(qty).filter(([, n]) => n > 0).map(([ticketTypeId, n]) => ({ ticketTypeId, qty: n }));
  return priceFestivalCart(saleTickets(state), state.sessions, selection, { channel: "counter", now, dayEndsMins: state.dayEndsMins, ignoreOrderLimits: true, held: heldFromGuest(guest) });
}
