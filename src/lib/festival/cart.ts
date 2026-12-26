import { DEFAULT_DAY_ENDS_MINS, type PassIncludes, type Session, type TicketKind, type TicketType } from "@/contracts";
import { counterOpen } from "@/lib/festival/day";

/**
 * Pricing and rules for a festival order: per-day entry, per-day add-ons and season passes.
 *
 * Pure and client-safe (no database, no `server-only`): the buyer's ticket picker and the staff
 * portal call `priceFestivalCart` for the on-screen total and messages, and the server calls the
 * same function inside `buildFestivalLines` (services/festival/lines) with fresh stock, so the two
 * can't disagree about a rule. The server stays the authority: it re-prices from the database.
 *
 * The rules, in the order they are checked for each picked ticket type:
 *  1. It must be an `entry`, `addon` or `pass` ticket of this event.
 *  2. Its `channel` must allow where it is being sold (`both`, or exactly `online` / `counter`).
 *  3. Its day must still be buyable. Online: until that day's session ends. Counter: until the end
 *     of the IST date that session ends on (staff keep selling when a day runs late), never later.
 *     A pass is buyable until the last day by the same rule.
 *  4. At most `min(ticket.perOrderMax, opts.maxPerType)` of it per order. `maxPerType` is the journey
 *     template's `rules.maxPerOrder`: for festivals it caps EACH ticket type, not the order's total
 *     (one order covers several days and add-ons; a total cap of 8 would stop a family of four
 *     buying two days). Skipped with `ignoreOrderLimits` (host/counter overrides).
 *  5. Enough stock (`remaining`).
 *  6. Pass tiers: passes sharing an `itemKey` are tiers sold one after another. Only the first tier,
 *     IN THE ORDER GIVEN (the repository returns tickets by `sort`), that this channel sells and that
 *     has stock left can be bought; the others answer `pass_tier_unavailable`.
 *  7. An add-on for day D needs entry for day D: an entry ticket for D or a pass in this order, or one
 *     the guest already holds (`opts.held`). Passes and day entries can be mixed freely.
 *  8. With `entryPerAddon` (buyers ordering online): no more of an add-on for day D than people this order admits on
 *     D (its passes plus its entry tickets for D). Each kind of add-on counts on its own: 2 DJ + 2 Movie Night is two
 *     people, so two entries. Entry the guest already holds counts, less the same add-ons they already bought (`heldSpare`).
 */

/** Tickets with this quantity (or more) are unlimited. Same number as services/inventory `UNLIMITED`. */
export const CART_UNLIMITED = 9999;

export type CartChannel = "online" | "counter";
export type CartTicket = TicketType & { remaining?: number };
export type CartSession = Pick<Session, "id" | "startsAt" | "endsAt" | "label">;
export interface CartSelection { ticketTypeId: string; qty: number }

/** Entry the guest already has from earlier confirmed bookings for this event. */
export interface HeldEntry {
  /** Holds a pass that admits on every day. */
  pass: boolean;
  /** Session ids they hold day entry for. */
  entryDays: string[];
  /** How many of each they hold. Left out where only whether they can get in matters (staff sales). */
  counts?: {
    /** Passes that admit, each good for one person every day. */
    passes: number;
    /** Day-entry tickets by session id. */
    entries: Record<string, number>;
    /** Add-ons already bought, by ticket type id. */
    addons: Record<string, number>;
  };
}
export const NO_HELD_ENTRY: HeldEntry = { pass: false, entryDays: [] };

/** How many more of an add-on the entry a guest already holds for its day allows. No limit when the counts aren't known. */
export function heldSpare(held: HeldEntry, sessionId: string, addonId: string): number {
  if (!held.pass && !held.entryDays.includes(sessionId)) return 0;
  if (!held.counts) return Infinity;
  const { passes, entries, addons } = held.counts;
  return Math.max(0, passes + (entries[sessionId] ?? 0) - (addons[addonId] ?? 0));
}

export interface CartOptions {
  /** When the event's day ends (its festival setup); the counter sells a day until then. Left out: 6 AM. Not used online. */
  dayEndsMins?: number;
  channel: CartChannel;
  now: Date;
  /** The template's `rules.maxPerOrder`, applied per ticket type (rule 4). */
  maxPerType?: number;
  ignoreOrderLimits?: boolean;
  held?: HeldEntry;
  /** Rule 8: as many entries (or passes) as there are of each add-on. */
  entryPerAddon?: boolean;
}

export interface CartLine {
  ticketTypeId: string;
  kind: Exclude<TicketKind, "standard">;
  itemKey: string | null;
  /** The ticket's own name ("Movie Night"). */
  name: string;
  /** Name plus day ("Movie Night · Day 4"): what the booking line shows. */
  label: string;
  /** The day it is for; null for a pass. */
  sessionId: string | null;
  dayLabel: string | null;
  startsAt: string;
  endsAt: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export type CartIssueCode =
  | "empty" | "unknown_ticket" | "not_festival_ticket" | "wrong_channel" | "session_unavailable" | "per_order_max" | "sold_out" | "pass_tier_unavailable" | "addon_needs_entry";
export interface CartIssue {
  code: CartIssueCode;
  message: string;
  ticketTypeId: string | null;
  /** How the server answers it: 400 = the request is wrong, 409 = it lost to stock or time. */
  status: 400 | 409;
}

export interface CartResult {
  /** No issues: this order can be placed as it is. */
  ok: boolean;
  /** Priced lines for every valid pick, in ticket order. Invalid picks are left out. */
  lines: CartLine[];
  /** Sum of the lines (rupees, before any convenience fee). */
  total: number;
  issues: CartIssue[];
  /** `issues[].message`, for showing as they are. */
  messages: string[];
  /** Earliest line start / latest line end; null with no lines. */
  startsAt: string | null;
  endsAt: string | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const KINDS: TicketKind[] = ["entry", "addon", "pass"];
const ms = (iso: string) => new Date(iso).getTime();

/** What this channel charges for a ticket: the counter price at the counter when one is set, else the pre-booking price. */
export const festivalUnitPrice = (t: Pick<TicketType, "price" | "counterPrice">, channel: CartChannel) => (channel === "counter" ? t.counterPrice ?? t.price : t.price);

export const sellsOn = (t: Pick<TicketType, "channel">, channel: CartChannel) => t.channel === "both" || t.channel === channel;

/** Stock left. Uses `remaining` when the caller has it (the server's inventory), else `qty - sold`. */
export const cartRemaining = (t: CartTicket) => (t.qty >= CART_UNLIMITED ? CART_UNLIMITED : Math.max(0, t.remaining ?? t.qty - t.sold));

/** Whether a pass admits on every day (a pass without `includes` does: that is what a pass is). */
export const passAdmits = (t: { kind: TicketKind; includes: PassIncludes | null }) => t.kind === "pass" && (t.includes?.entryAllDays ?? true);

const byStart = (sessions: CartSession[]) => [...sessions].sort((a, b) => ms(a.startsAt) - ms(b.startsAt));

/** Rule 3. `end` is when the day (or, for a pass, the last day) finishes. */
function stillBuyable(endsAt: string, channel: CartChannel, now: Date, dayEndsMins: number) {
  if (channel === "online") return ms(endsAt) > now.getTime();
  // Counter: an overrunning day can still sell, until the event's day ends.
  return counterOpen(endsAt, now, dayEndsMins);
}

/**
 * The tier of each pass group that is on sale right now on this channel: the first, in the order
 * given, with stock left. Keyed by `itemKey`; a pass without an `itemKey` is its own group (keyed by its id).
 */
export function passTierOnSale(tickets: CartTicket[], channel: CartChannel): Map<string, string> {
  const open = new Map<string, string>();
  for (const t of tickets) {
    if (t.kind !== "pass" || !sellsOn(t, channel)) continue;
    const group = t.itemKey ?? t.id;
    if (!open.has(group) && cartRemaining(t) > 0) open.set(group, t.id);
  }
  return open;
}

export interface FestivalSaleItem {
  ticket: CartTicket;
  session: CartSession | null;
  /** What this channel charges now. */
  price: number;
  remaining: number;
  /** Can be added to an order on this channel right now (ignoring what else is in the order). */
  available: boolean;
  /** Why not, when `available` is false. */
  reason: "wrong_channel" | "session_unavailable" | "sold_out" | "pass_tier_unavailable" | null;
}

/**
 * Every entry / add-on / pass ticket of the event with its price and availability on one channel,
 * in ticket order. For building pickers ("Day 1: Entry ₹100, DJ ₹150 …") and the staff sale list;
 * `standard` tickets are left out.
 */
export function festivalSaleItems(tickets: CartTicket[], sessions: CartSession[], opts: { channel: CartChannel; now: Date; dayEndsMins?: number }): FestivalSaleItem[] {
  const ordered = byStart(sessions);
  const last = ordered[ordered.length - 1];
  const tiers = passTierOnSale(tickets, opts.channel);
  return tickets
    .filter((t) => KINDS.includes(t.kind))
    .map((t) => {
      const session = t.kind === "pass" ? null : sessions.find((s) => s.id === t.sessionId) ?? null;
      const remaining = cartRemaining(t);
      const end = t.kind === "pass" ? last?.endsAt : session?.endsAt;
      let reason: FestivalSaleItem["reason"] = null;
      if (!sellsOn(t, opts.channel)) reason = "wrong_channel";
      else if (!end || !stillBuyable(end, opts.channel, opts.now, opts.dayEndsMins ?? DEFAULT_DAY_ENDS_MINS)) reason = "session_unavailable";
      else if (remaining <= 0) reason = "sold_out";
      else if (t.kind === "pass" && tiers.get(t.itemKey ?? t.id) !== t.id) reason = "pass_tier_unavailable";
      // Not sold here: show what it costs where it is sold (a venue-only ride shows what staff charge).
      const priceOn: CartChannel = reason === "wrong_channel" ? (opts.channel === "online" ? "counter" : "online") : opts.channel;
      return { ticket: t, session, price: festivalUnitPrice(t, priceOn), remaining, available: reason === null, reason };
    });
}

/**
 * Price a selection and check it against every rule above. Never throws: problems come back in
 * `issues` (first one first), and `lines` / `total` cover the picks that are fine, so a screen can
 * show a running total next to the messages.
 */
export function priceFestivalCart(tickets: CartTicket[], sessions: CartSession[], selection: CartSelection[], opts: CartOptions): CartResult {
  const issues: CartIssue[] = [];
  const issue = (code: CartIssueCode, status: 400 | 409, message: string, ticketTypeId: string | null = null) => void issues.push({ code, status, message, ticketTypeId });

  // One line per ticket type, so per-type limits can't be dodged by repeating a type.
  const picked = new Map<string, number>();
  for (const s of selection) if (s.qty > 0) picked.set(s.ticketTypeId, (picked.get(s.ticketTypeId) ?? 0) + s.qty);
  if (picked.size === 0) issue("empty", 400, "Pick at least one ticket");

  const ordered = byStart(sessions);
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const tiers = passTierOnSale(tickets, opts.channel);
  const held = opts.held ?? NO_HELD_ENTRY;
  const where = opts.channel === "online" ? "online" : "at the counter";

  for (const id of picked.keys()) if (!tickets.some((t) => t.id === id)) issue("unknown_ticket", 400, "Unknown ticket type", id);

  // Entry this order brings with it, counted before the add-on check so the order of picks doesn't matter.
  const chosen = tickets.filter((t) => picked.has(t.id));
  const orderHasPass = chosen.some(passAdmits);
  const orderPasses = chosen.filter(passAdmits).reduce((s, t) => s + picked.get(t.id)!, 0);
  const admittedOn = (sessionId: string) => orderPasses + chosen.filter((t) => t.kind === "entry" && t.sessionId === sessionId).reduce((s, t) => s + picked.get(t.id)!, 0);
  const orderEntryDays = new Set(chosen.filter((t) => t.kind === "entry" && t.sessionId).map((t) => t.sessionId!));

  const lines: CartLine[] = [];
  for (const t of chosen) {
    const qty = picked.get(t.id)!;
    if (!KINDS.includes(t.kind)) {
      issue("not_festival_ticket", 400, `${t.name} can't be bought as part of this event's tickets`, t.id);
      continue;
    }
    const session = t.kind === "pass" ? null : sessions.find((s) => s.id === t.sessionId) ?? null;
    const startsAt = t.kind === "pass" ? first?.startsAt : session?.startsAt;
    const endsAt = t.kind === "pass" ? last?.endsAt : session?.endsAt;
    const name = session ? `${t.name} · ${session.label}` : t.name;
    if (!sellsOn(t, opts.channel)) {
      issue("wrong_channel", 400, t.channel === "counter" ? `${name} is only sold at the venue` : `${name} is only sold online`, t.id);
      continue;
    }
    if (!startsAt || !endsAt || !stillBuyable(endsAt, opts.channel, opts.now, opts.dayEndsMins ?? DEFAULT_DAY_ENDS_MINS)) {
      issue("session_unavailable", 409, `${name} is no longer available ${where}`, t.id);
      continue;
    }
    const cap = Math.min(t.perOrderMax, opts.maxPerType ?? Infinity);
    if (!opts.ignoreOrderLimits && qty > cap) {
      issue("per_order_max", 400, `Max ${cap} × ${name} per order`, t.id);
      continue;
    }
    const remaining = cartRemaining(t);
    if (t.kind === "pass" && remaining > 0 && tiers.get(t.itemKey ?? t.id) !== t.id) {
      const open = tickets.find((x) => x.id === tiers.get(t.itemKey ?? t.id));
      issue("pass_tier_unavailable", 409, open ? `${t.name} isn't on sale yet: ${open.name} is still available` : `${t.name} isn't on sale`, t.id);
      continue;
    }
    if (remaining < qty) {
      const next = t.kind === "pass" && remaining === 0 ? tickets.find((x) => x.id === tiers.get(t.itemKey ?? t.id)) : undefined;
      if (next) issue("pass_tier_unavailable", 409, `${t.name} is sold out. ${next.name} is on sale now.`, t.id);
      else issue("sold_out", 409, remaining === 0 ? `${name} is sold out` : `Only ${remaining} × ${name} left`, t.id);
      continue;
    }
    if (t.kind === "addon" && !(orderHasPass || held.pass || orderEntryDays.has(session!.id) || held.entryDays.includes(session!.id))) {
      issue("addon_needs_entry", 400, `${name} needs entry for ${session!.label}: add that day's entry or a pass`, t.id);
      continue;
    }
    const short = opts.entryPerAddon && t.kind === "addon" ? qty - admittedOn(session!.id) - heldSpare(held, session!.id, t.id) : 0;
    if (short > 0) {
      issue("addon_needs_entry", 400, `${name} needs one entry per person: add ${short} more for ${session!.label}, or pick fewer`, t.id);
      continue;
    }
    const unitPrice = festivalUnitPrice(t, opts.channel);
    lines.push({
      ticketTypeId: t.id,
      kind: t.kind as CartLine["kind"],
      itemKey: t.itemKey,
      name: t.name,
      label: name,
      sessionId: session?.id ?? null,
      dayLabel: session?.label ?? null,
      startsAt,
      endsAt,
      qty,
      unitPrice,
      amount: r2(qty * unitPrice),
    });
  }

  return {
    ok: issues.length === 0,
    lines,
    total: r2(lines.reduce((s, l) => s + l.amount, 0)),
    issues,
    messages: issues.map((i) => i.message),
    startsAt: lines.length ? lines.reduce((m, l) => (ms(l.startsAt) < ms(m) ? l.startsAt : m), lines[0].startsAt) : null,
    endsAt: lines.length ? lines.reduce((m, l) => (ms(l.endsAt) > ms(m) ? l.endsAt : m), lines[0].endsAt) : null,
  };
}
