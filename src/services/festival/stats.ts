import "server-only";
import {
  CASH_PURSE, ENTRY_ITEM_KEY, normaliseCardUid, parsePurse,
  type Booking, type Booth, type BoothType, type Entitlement, type EventStaff, type FestivalAuditRow, type FestivalStats, type LedgerEntry, type LedgerType, type Listing,
  type OpsEvent, type OpsHandoverRow, type Redemption, type Session, type TicketType, type User, type WalletCard,
} from "@/contracts";
import { repo } from "@/repositories";
import { SPLIT_LABEL, splitWords } from "@/lib/split-payment";
import { passAdmits } from "@/lib/festival/cart";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatMins, fromISO } from "@/lib/time";
import { forbidden, notFound } from "../errors";
import { assertOperate, inScope, type HostContext } from "../host";
import { accountPhones, accountsToLook, bookingPhone, cardPhone, tagsByPhone, tagsOf, tagsText } from "../member-tags";
import { dayEndsOf, entryItemKeys, eventDay, festivalOf, sessionDay } from "./config";
import { ENTITLED } from "./lines";
import { assertOps, managerSeesMoney, resolveOpsContext } from "./ops-context";
import { assertCanAny, can } from "../host-permissions";

/**
 * Stats and the activity log for a festival. Nothing here keeps a counter of its own: every number
 * is worked out from bookings, entitlements, redemptions and the wallet ledger each time, so the
 * screens always reconcile with each other and with the card balances.
 *
 * What "day" means, section by section (a `day` filter is one IST date;
 * things done after midnight belong to the event day that just ended until the hour the event sets, see lib/festival/day):
 * - Sales: the day the line is FOR (its session), not when it was bought. Pass lines have no day,
 *   so they only show under "All days" (Σ byDay.revenue + pass revenue = revenue).
 * - Gate and add-ons: the day of the entitlement (a Day 1 guest admitted at 00:15 still counts for
 *   Day 1); rows whose entitlement has no day fall back to the row's own `day`. Undated pass credits
 *   only show under "All days".
 * - Wallet, booths: the ledger row's `day`. `unspent` under a day filter is the money left on cards
 *   at the END of that day (everything up to and including it).
 * - Staff handover: the ledger row's `day`; counter sales by the event day the booking was made on
 *   (that is when the operator took the money). Same rules as the staff portal's own
 *   `handover()` (services/festival/handover), which needs an operator and one day; this one works
 *   for the whole event too and reads the sale from the booking (its booth from the `sale` ops event).
 *
 * Money rules:
 * - Only the `cash` purse is money. `item:*` purses count units and are never added to a rupee total.
 * - Sums are done in integer paise and converted once, so parts always add up to their totals.
 * - A booking's discount is spread over its lines in proportion (the last line takes the rounding).
 *
 * Cost: a fixed number of queries per call (no per-row lookups), everything else in memory in one
 * pass over each list.
 */

const P = (rupees: number) => Math.round(rupees * 100);
const R = (paise: number) => paise / 100;
/** The cash in `paise` of a payment made part cash, part UPI (`cashPart` is rupees). */
const splitCashP = (cashPart: number | null | undefined, paise: number) => Math.min(P(cashPart ?? 0), paise);
/** An amount under the method(s) it came in by: a split payment counts as cash and as UPI. */
const partsP = (method: string, cashPart: number | null | undefined, paise: number) => {
  if (method !== "split") return [{ method, p: paise }];
  const cash = splitCashP(cashPart, paise);
  return [{ method: "cash", p: cash }, { method: "upi", p: paise - cash }].filter((x) => x.p > 0);
};
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A `?day=` value: a valid IST date, or null for the whole event. */
export const parseDay = (v: string | null | undefined): string | null => (v && DAY_RE.test(v) ? v : null);

export interface FestivalStatsExtras {
  /** Net of manual `adjust` rows on the cash purse (rupees). Part of `unspent`; the contract has no field for it. */
  adjustments: number;
  /** Add-on credits that were moved onto cards: units taken at activity booths, and units still on cards. */
  cardCredits: { itemKey: string; label: string; used: number; left: number }[];
}
/** `FestivalStats` plus the few numbers the contract has no place for. */
export type FestivalStatsResult = FestivalStats & { extras: FestivalStatsExtras };

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

interface Base {
  listing: Listing;
  sessions: Session[];
  tickets: TicketType[];
  booths: Booth[];
  staff: EventStaff[];
  sessionById: Map<string, Session>;
  /** sessionId → IST date. */
  dayOf: Map<string, string>;
  /** The event day an instant belongs to (see `eventDay`). */
  dayAt: (at: Date) => string;
  ticketById: Map<string, TicketType>;
  /**
   * The entry purse a ledger row is on, or null. Entry on the card is a dated credit of an admission
   * item key (`entryItemKeys`): loaded at the box office (or bought on a tap) and taken at the gate.
   * Decided from the row alone, never from the event's current `entryMode`, so history reads the same
   * after the setting changes.
   */
  entryPurse: (purse: string) => { itemKey: string; sessionId: string } | null;
}

async function loadBase(listingId: string): Promise<Base> {
  const listing = await repo.listings.byId(listingId);
  if (!listing) throw notFound("Event not found");
  const [sessions, tickets, booths, staff] = await Promise.all([
    repo.listings.sessions([listingId]),
    repo.listings.ticketTypes([listingId]),
    repo.festival.booths.listByListing(listingId),
    repo.festival.staff.byListing(listingId),
  ]);
  sessions.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  const entryKeys = new Set(entryItemKeys(tickets));
  return {
    entryPurse: (purse) => {
      const p = parsePurse(purse);
      return !p.cash && p.sessionId && entryKeys.has(p.itemKey) ? { itemKey: p.itemKey, sessionId: p.sessionId } : null;
    },
    listing,
    sessions,
    tickets,
    booths,
    staff,
    sessionById: new Map(sessions.map((s) => [s.id, s])),
    dayAt: (at) => eventDay(sessions, at, dayEndsOf(listing)),
    dayOf: new Map(sessions.map((s) => [s.id, sessionDay(s)])),
    ticketById: new Map(tickets.map((t) => [t.id, t])),
  };
}

/** Names for operator ids: the event's staff name first, then the account's (as the staff portal's `opsNames`). One lookup per person not on the staff list. */
async function operatorNames(base: Base, ids: Iterable<string>): Promise<Map<string, string | null>> {
  const want = new Set(ids);
  const names = new Map<string, string | null>();
  if (!want.size) return names;
  const missing: string[] = [];
  for (const id of want) {
    const name = base.staff.find((s) => s.userId === id && s.name)?.name ?? null;
    if (name) names.set(id, name);
    else missing.push(id);
  }
  const users = await Promise.all(missing.map((id) => repo.users.byId(id)));
  missing.forEach((id, i) => names.set(id, (users[i] as User | null)?.name ?? null));
  return names;
}

/** Every day the screens can show: the event's days, plus any other date that has ledger, redemption or food bill rows. */
function dayList(base: Base, extra: Iterable<string>): FestivalStats["days"] {
  const days: FestivalStats["days"] = [];
  for (const s of base.sessions) {
    const day = base.dayOf.get(s.id)!;
    if (!days.some((d) => d.day === day)) days.push({ day, sessionId: s.id, label: s.label || formatDate(day) });
  }
  const stray = [...new Set(extra)].filter((d) => DAY_RE.test(d) && !days.some((x) => x.day === d)).sort();
  for (const day of stray) days.push({ day, sessionId: null, label: formatDate(day) });
  return days.sort((a, b) => a.day.localeCompare(b.day));
}

// ---------------------------------------------------------------------------
// Sales lines and entitlement units (derived from bookings)
// ---------------------------------------------------------------------------

type SaleKind = "entry" | "addon" | "pass";
/** An imported booking marked as paid was paid on the site it was sold on (BookMyShow and the like), not on tonite. */
const methodOf = (b: Booking) => (b.importId && b.paymentMethod === "online" ? "elsewhere" : b.paymentMethod ?? (b.paymentRef ? "online" : b.price.total === 0 ? "free" : "online"));
/**
 * Where a sale was made: on the site, by the organiser's team at the event (staff portal or host console), or
 * elsewhere and imported from a sheet. Imports are never counter sales: nobody at the event took that money.
 */
const sourceOf = (b: Booking): "online" | "counter" | "import" => (b.importId ? "import" : (b.source ?? "online") === "host" ? "counter" : "online");
const valueP = (b: Booking) => P(b.price.subtotal - b.price.discount);

interface SaleLine {
  booking: Booking;
  /** Of `paise`: cash, when the booking was paid part cash, part UPI (else 0). */
  cashPaise: number;
  ticketTypeId: string | null;
  kind: SaleKind;
  itemKey: string;
  name: string;
  label: string;
  sessionId: string | null;
  day: string | null;
  qty: number;
  unitPrice: number;
  /** This line's share of the booking's ticket value (subtotal − discount), in paise. */
  paise: number;
}

function saleLines(base: Base, bookings: Booking[]): SaleLine[] {
  const out: SaleLine[] = [];
  for (const b of bookings) {
    const gross = b.items.map((it) => P(it.unitPrice * it.qty));
    const total = gross.reduce((s, g) => s + g, 0);
    const value = valueP(b);
    let given = 0;
    const cashP = b.paymentMethod === "split" ? splitCashP(b.cashPart, value) : 0;
    let cashGiven = 0;
    b.items.forEach((it, i) => {
      const last = i === b.items.length - 1;
      const share = last ? value - given : total > 0 ? Math.floor((value * gross[i]) / total) : 0;
      given += share;
      // A split booking's cash, spread over its lines the same way, so the days of an event add up to what was taken.
      const cashShare = value > 0 ? Math.round((cashP * given) / value) - cashGiven : 0;
      cashGiven += cashShare;
      const t = it.ticketTypeId ? base.ticketById.get(it.ticketTypeId) : undefined;
      const kind: SaleKind = t?.kind === "pass" ? "pass" : t?.kind === "addon" || !t ? "addon" : "entry";
      const sessionId = kind === "pass" ? null : it.sessionId ?? t?.sessionId ?? null;
      out.push({
        booking: b,
        ticketTypeId: it.ticketTypeId,
        kind,
        itemKey: t ? t.itemKey ?? t.id : "other",
        name: t?.name ?? it.label,
        label: it.label,
        sessionId,
        day: sessionId ? base.dayOf.get(sessionId) ?? null : null,
        qty: it.qty,
        unitPrice: it.unitPrice,
        paise: share,
        cashPaise: cashShare,
      });
    });
  }
  return out;
}

interface Unit {
  id: string;
  bookingId: string;
  kind: "entry" | "addon";
  itemKey: string;
  label: string;
  sessionId: string | null;
  qty: number;
  used: number;
}

/**
 * What every counted booking entitles its holder to, keyed by entitlement id.
 *
 * Entitlement rows are only written the first time a booking is scanned (`ensureEntitlements`), so
 * before and early in the event the table undercounts. This mirrors that function's rules (same
 * deterministic ids) to derive the rows that don't exist yet, and takes `qty` / `used` from the
 * stored row when there is one. Stored rows of bookings that no longer count (cancelled after being
 * partly used) are kept as they are.
 */
function entitlementUnits(base: Base, counted: Booking[], rows: Entitlement[]): Map<string, Unit> {
  const out = new Map<string, Unit>();
  const add = (u: Unit) => out.set(u.id, u);
  for (const b of counted) {
    b.items.forEach((it, line) => {
      const t = it.ticketTypeId ? base.ticketById.get(it.ticketTypeId) : undefined;
      if (!t) return;
      const id = `ent_${b.id}_${line}`;
      if (t.kind === "entry" || t.kind === "addon") {
        const sessionId = it.sessionId ?? t.sessionId;
        if (sessionId) add({ id, bookingId: b.id, kind: t.kind, itemKey: t.itemKey ?? (t.kind === "entry" ? ENTRY_ITEM_KEY : t.id), label: t.name, sessionId, qty: it.qty, used: 0 });
      } else if (t.kind === "pass") {
        if (passAdmits(t))
          for (const s of base.sessions) {
            const dayEntry = base.tickets.find((x) => x.kind === "entry" && x.sessionId === s.id);
            add({ id: `${id}_${s.id}`, bookingId: b.id, kind: "entry", itemKey: dayEntry?.itemKey ?? "entry", label: dayEntry?.name ?? "Entry", sessionId: s.id, qty: it.qty, used: 0 });
          }
        for (const c of t.includes?.credits ?? []) add({ id: `${id}_c_${c.itemKey}`, bookingId: b.id, kind: "addon", itemKey: c.itemKey, label: c.label, sessionId: null, qty: c.qty * it.qty, used: 0 });
      }
    });
  }
  for (const e of rows) out.set(e.id, { id: e.id, bookingId: e.bookingId, kind: e.kind, itemKey: e.itemKey, label: e.label, sessionId: e.sessionId, qty: e.qty, used: e.used });
  return out;
}

/**
 * A readable name for an item key: the add-on / entry ticket's name, else a pass credit's label.
 *
 * One add-on can be something different each day ("Movie: Hera Pheri" on Day 4, another film on Day 3)
 * under one item key. With `sessionId` it is that day's own name. Without one (a pass credit, good on
 * any day) it is the credit's label, never one of the days' names.
 */
function itemLabels(base: Base, units?: Iterable<Unit>): (itemKey: string, sessionId?: string | null) => string {
  const names = new Map<string, string>();
  const offer = (key: string | null, name: string) => {
    if (key && name && (!names.has(key) || name.length < names.get(key)!.length)) names.set(key, name);
  };
  for (const t of base.tickets) if (t.kind !== "standard") offer(t.itemKey ?? t.id, t.name);
  const fallback = new Map<string, string>();
  for (const t of base.tickets) for (const c of t.includes?.credits ?? []) if (!fallback.has(c.itemKey)) fallback.set(c.itemKey, c.label);
  for (const u of units ?? []) if (!fallback.has(u.itemKey)) fallback.set(u.itemKey, u.label);
  const dated = new Map<string, Map<string, string>>();
  for (const t of base.tickets) {
    if (t.kind !== "addon" || !t.sessionId) continue;
    const key = t.itemKey ?? t.id;
    if (!dated.has(key)) dated.set(key, new Map());
    dated.get(key)!.set(t.sessionId, t.name);
  }
  return (key, sessionId) => {
    const byDay = dated.get(key);
    const own = sessionId ? byDay?.get(sessionId) : undefined;
    if (own) return own;
    const varies = !!byDay && new Set(byDay.values()).size > 1;
    return (varies ? fallback.get(key) : undefined) ?? names.get(key) ?? fallback.get(key) ?? key;
  };
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

const HOUR_ORDER = (h: number) => (h + 18) % 24; // an event evening reads 6 AM … 5 AM, so after-midnight arrivals come last

export async function festivalStats(listingId: string, opts: { day?: string | null } = {}, now: Date = new Date()): Promise<FestivalStatsResult> {
  const day = parseDay(opts.day);
  const base = await loadBase(listingId);
  const [allBookings, entRows, redemptions, ledger, cards, saleEvents, foodBills] = await Promise.all([
    repo.bookings.listForTargets([listingId], []),
    repo.festival.entitlements.byListing(listingId),
    repo.festival.redemptions.listByListing(listingId),
    repo.festival.ledger.listByListing(listingId),
    repo.festival.cards.listByListing(listingId),
    repo.festival.opsEvents.listByListing(listingId, { kind: "sale" }),
    repo.festival.foodBills.listByListing(listingId),
  ]);
  const counted = allBookings.filter((b) => ENTITLED.includes(b.status));
  const units = entitlementUnits(base, counted, entRows);
  const labelOf = itemLabels(base, units.values());
  const days = dayList(base, [...ledger.map((l) => l.day), ...redemptions.map((r) => r.day), ...foodBills.flatMap((b) => (b.refund ? [b.day, b.refund.day] : [b.day]))]);
  const dayLabel = (d: string) => days.find((x) => x.day === d)?.label ?? formatDate(d);
  const inDay = (d: string | null) => !day || d === day;

  // ---- Sales -------------------------------------------------------------
  const lines = saleLines(base, counted);
  const shown = day ? lines.filter((l) => l.day === day) : lines;
  const byItem = new Map<string, FestivalStats["sales"]["byItem"][number] & { p: number; on: number; co: number; im: number }>();
  const byMethod = new Map<string, { p: number; orders: Set<string> }>();
  const orders = new Set<string>();
  let revenueP = 0;
  let onlineP = 0;
  let importedP = 0;
  for (const l of shown) {
    const name = l.itemKey === "other" ? l.name : labelOf(l.itemKey, l.sessionId);
    // An add-on that goes by a different name each day (a film per evening) gets a row per name.
    const key = l.itemKey === "other" ? `${l.kind}:other` : `${l.kind}:${l.itemKey}:${name}`;
    const row = byItem.get(key) ?? { itemKey: l.itemKey, name, kind: l.kind, qty: 0, revenue: 0, online: 0, counter: 0, imported: 0, p: 0, on: 0, co: 0, im: 0 };
    const from = sourceOf(l.booking);
    row.qty += l.qty;
    row.p += l.paise;
    if (from === "online") row.on += l.paise;
    else if (from === "import") row.im += l.paise;
    else row.co += l.paise;
    byItem.set(key, row);
    const how = methodOf(l.booking);
    for (const part of how === "split" ? [{ method: "cash", p: l.cashPaise }, { method: "upi", p: l.paise - l.cashPaise }] : [{ method: how as string, p: l.paise }]) {
      if (how === "split" && !part.p) continue;
      const m = byMethod.get(part.method) ?? { p: 0, orders: new Set<string>() };
      m.p += part.p;
      m.orders.add(l.booking.id);
      byMethod.set(part.method, m);
    }
    orders.add(l.booking.id);
    revenueP += l.paise;
    if (from === "online") onlineP += l.paise;
    else if (from === "import") importedP += l.paise;
  }
  const kindOrder: Record<SaleKind, number> = { entry: 0, addon: 1, pass: 2 };
  const salesByDay = days.map((d) => {
    const mine = lines.filter((l) => l.day === d.day);
    return { day: d.day, label: d.label, revenue: R(mine.reduce((s, l) => s + l.paise, 0)), orders: new Set(mine.map((l) => l.booking.id)).size };
  });
  const passSold = new Map<string, number>();
  for (const l of lines) if (l.kind === "pass" && l.ticketTypeId) passSold.set(l.ticketTypeId, (passSold.get(l.ticketTypeId) ?? 0) + l.qty);

  // ---- Gate and add-ons ----------------------------------------------------
  const unitDay = (u: Unit | undefined) => (u?.sessionId ? base.dayOf.get(u.sessionId) ?? null : null);
  const expectedByDay = new Map<string, number>();
  for (const u of units.values()) {
    const d = unitDay(u);
    if (u.kind === "entry" && d) expectedByDay.set(d, (expectedByDay.get(d) ?? 0) + u.qty);
  }
  const admittedByDay = new Map<string, number>();
  const hours = new Map<number, number>();
  const addons = new Map<string, FestivalStats["addons"][number]>();
  const addonRow = (itemKey: string, sessionId: string | null) => {
    const label = labelOf(itemKey, sessionId);
    const key = `${itemKey}:${label}`;
    if (!addons.has(key)) addons.set(key, { itemKey, label, sold: 0, loadedToCards: 0, used: 0, unused: 0 });
    return addons.get(key)!;
  };
  for (const t of base.tickets) if (t.kind === "addon") addonRow(t.itemKey ?? t.id, t.sessionId);
  /** Under a day filter an add-on counts when it was bought for that day; undated pass credits only under "All days". */
  const addonShown = (u: Unit) => !day || unitDay(u) === day;
  for (const u of units.values()) {
    if (u.kind !== "addon" || !addonShown(u)) continue;
    const row = addonRow(u.itemKey, u.sessionId);
    row.sold += u.qty;
    row.unused += Math.max(0, u.qty - u.used);
  }

  interface BoothAgg { charges: number; revenueP: number; gstP: number; discountP: number; topupsP: number; admits: number; items: Map<string, { qty: number; p: number }> }
  const boothAgg = new Map<string, BoothAgg>();
  const boothOf = (id: string | null) => {
    const key = id ?? "";
    if (!boothAgg.has(key)) boothAgg.set(key, { charges: 0, revenueP: 0, gstP: 0, discountP: 0, topupsP: 0, admits: 0, items: new Map() });
    return boothAgg.get(key)!;
  };

  for (const r of redemptions) {
    const u = units.get(r.entitlementId);
    const d = unitDay(u) ?? r.day;
    if (r.kind === "admit") {
      admittedByDay.set(d, (admittedByDay.get(d) ?? 0) + r.qty);
      if (inDay(d)) {
        const hour = Math.floor(fromISO(r.createdAt).mins / 60);
        hours.set(hour, (hours.get(hour) ?? 0) + r.qty);
        boothOf(r.boothId).admits += r.qty;
      }
      continue;
    }
    if (u && u.kind === "addon" && addonShown(u)) {
      if (r.kind === "load_card") addonRow(u.itemKey, u.sessionId).loadedToCards += r.qty;
      else addonRow(u.itemKey, u.sessionId).used += r.qty;
    }
    // A credit used straight from the QR at an activity booth is that booth's "admit".
    if (r.kind === "use" && inDay(d)) boothOf(r.boothId).admits += r.qty;
  }

  // Entry on the card: a gate tap (`credit_use` on an entry purse) lets people in exactly like a QR admit.
  // A unit is either admitted from the QR or moved onto a card (`load_card` uses it up on the QR), so the
  // two never count the same person. Day = the purse's day (as a QR admit takes its ticket's day); a
  // refunded tap comes off the day and hour of the tap it reverses.
  const tappedByDay = new Map<string, number>();
  const loadedByDay = new Map<string, number>();
  const bump = <K,>(m: Map<K, number>, k: K, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  const entryDayOf = (l: LedgerEntry) => {
    const e = base.entryPurse(l.purse);
    return (e ? base.dayOf.get(e.sessionId) : null) ?? l.day;
  };
  const tap = (d: string, at: string, n: number) => {
    bump(admittedByDay, d, n);
    bump(tappedByDay, d, n);
    if (inDay(d)) bump(hours, Math.floor(fromISO(at).mins / 60), n);
  };

  // ---- Wallet, booths, handover: one pass over the ledger -------------------
  const ledgerById = new Map(ledger.map((l) => [l.id, l]));
  const w = { cardFeesP: 0, loadedP: 0, compP: 0, spentP: 0, refundedP: 0, unspentP: 0, adjustP: 0 };
  const loadMethods = new Map<string, { p: number; count: number }>();
  const walletDay = new Map<string, { loadedP: number; spentP: number }>();
  const credits = new Map<string, { itemKey: string; label: string; used: number; left: number }>();
  interface Hand { operatorId: string; boothId: string | null; cashP: number; upiP: number; cardP: number; compP: number; salesP: number; foodP: number; count: number }
  const hands = new Map<string, Hand>();
  const hand = (operatorId: string, boothId: string | null) => {
    const key = `${operatorId}|${boothId ?? ""}`;
    if (!hands.has(key)) hands.set(key, { operatorId, boothId, cashP: 0, upiP: 0, cardP: 0, compP: 0, salesP: 0, foodP: 0, count: 0 });
    return hands.get(key)!;
  };
  /** Money taken from a guest. A missing method is treated as cash: the organiser should ask for it rather than miss it. */
  const collect = (h: Hand, method: string | null, paise: number, cashPart?: number | null) => {
    if (method === "split") {
      const cash = splitCashP(cashPart, paise);
      h.cashP += cash;
      h.upiP += paise - cash;
    } else if (method === "upi") h.upiP += paise;
    else if (method === "card") h.cardP += paise;
    else h.cashP += paise;
  };
  const isComp = (l: LedgerEntry) => l.type === "comp_topup" || (l.type === "topup" && l.method === "complimentary");
  const addItems = (agg: BoothAgg, l: LedgerEntry, sign: 1 | -1, amountP: number) => {
    const rows = l.items?.length ? l.items.map((i) => ({ name: i.name, qty: i.qty, p: P(i.unitPrice * i.qty) })) : [{ name: "Custom amount", qty: 1, p: Math.abs(amountP) }];
    for (const it of rows) {
      const cur = agg.items.get(it.name) ?? { qty: 0, p: 0 };
      cur.qty += sign * it.qty;
      cur.p += sign * it.p;
      agg.items.set(it.name, cur);
    }
  };

  for (const l of ledger) {
    if (l.purse !== CASH_PURSE) {
      // Item credits: units, never money.
      const pp = parsePurse(l.purse);
      if (pp.cash) continue;
      const purseDay = pp.sessionId ? base.dayOf.get(pp.sessionId) ?? null : null;
      if (base.entryPurse(l.purse)) {
        // Admission, not an add-on: counted in the gate block, never in `cardCredits`.
        const d = purseDay ?? l.day;
        const ref = l.refId ? ledgerById.get(l.refId) : undefined;
        if (l.type === "credit_use") {
          tap(d, l.createdAt, -l.amount);
          if (inDay(d)) boothOf(l.boothId).admits += -l.amount;
        } else if (l.type === "refund" && ref?.type === "credit_use") {
          const td = entryDayOf(ref);
          tap(td, ref.createdAt, -l.amount);
          if (inDay(td)) boothOf(ref.boothId ?? l.boothId).admits -= l.amount;
        } else if (l.type === "credit_load") {
          bump(loadedByDay, d, l.amount);
          // Bought with the card's money on a tap (the gate sells entry when short): no booking expected these people.
          if (ref?.type === "charge") bump(expectedByDay, d, l.amount);
        }
        continue;
      }
      if (!day || purseDay === day) {
        const label = labelOf(pp.itemKey, pp.sessionId);
        const key = `${pp.itemKey}:${label}`;
        const c = credits.get(key) ?? { itemKey: pp.itemKey, label, used: 0, left: 0 };
        c.left += l.amount;
        if (l.type === "credit_use") c.used += -l.amount;
        else if (l.type === "refund") c.used -= l.amount;
        credits.set(key, c);
      }
      if (inDay(l.day)) {
        if (l.type === "credit_use") boothOf(l.boothId).admits += -l.amount;
        else if (l.type === "refund") boothOf(ledgerById.get(l.refId ?? "")?.boothId ?? l.boothId).admits -= l.amount;
      }
      continue;
    }
    const amt = P(l.amount);
    if (!day || l.day <= day) w.unspentP += amt;
    const comp = isComp(l);
    if (l.type === "topup" || l.type === "comp_topup" || l.type === "charge") {
      const d = walletDay.get(l.day) ?? { loadedP: 0, spentP: 0 };
      if (l.type === "charge") d.spentP += -amt;
      else if (!comp) d.loadedP += amt;
      walletDay.set(l.day, d);
    }
    if (!inDay(l.day)) continue;
    if (l.type === "topup" || l.type === "comp_topup") {
      for (const part of partsP(comp ? "complimentary" : l.method ?? "cash", l.cashPart, amt)) {
        const m = loadMethods.get(part.method) ?? { p: 0, count: 0 };
        m.p += part.p;
        m.count++;
        loadMethods.set(part.method, m);
      }
      const h = hand(l.operatorId, l.boothId);
      h.count++;
      if (comp) {
        w.compP += amt;
        h.compP += amt;
      } else {
        w.loadedP += amt;
        boothOf(l.boothId).topupsP += amt;
        collect(h, l.method, P(l.collected), l.cashPart);
      }
    } else if (l.type === "card_fee") {
      const fee = P(l.collected);
      w.cardFeesP += fee;
      if (fee) {
        const h = hand(l.operatorId, l.boothId);
        h.count++;
        collect(h, l.method, fee, l.cashPart);
      }
    } else if (l.type === "charge") {
      w.spentP += -amt;
      const b = boothOf(l.boothId);
      b.charges++;
      b.revenueP += -amt;
      // GST as saved on the charge itself, never the stall's setting today.
      b.gstP += P(l.tax?.gst ?? 0);
      // Discounts likewise: what the rule took off at the time.
      b.discountP += P(l.discount?.amount ?? 0);
      addItems(b, l, 1, amt);
    } else if (l.type === "refund") {
      w.refundedP += amt;
      // A refund carries no booth of its own in the request: it belongs to the booth that made the charge.
      const charge = l.refId ? ledgerById.get(l.refId) : undefined;
      const b = boothOf(charge?.boothId ?? l.boothId);
      b.revenueP -= amt;
      b.gstP -= P((l.tax ?? charge?.tax)?.gst ?? 0);
      b.discountP -= P((l.discount ?? charge?.discount)?.amount ?? 0);
      addItems(b, l.items?.length ? l : charge ?? l, -1, amt);
    } else if (l.type === "adjust") w.adjustP += amt;
    // Money recorded on any other kind of row still has to be handed over (same rule as the staff portal's `handover`).
    if (l.collected > 0 && l.type !== "topup" && l.type !== "comp_topup" && l.type !== "card_fee") {
      const h = hand(l.operatorId, l.boothId);
      h.count++;
      collect(h, l.method, P(l.collected), l.cashPart);
    }
  }

  // Counter sales: money the operator took for tickets, on the day it was taken. The staff portal
  // records each one as an immutable `sale` event (the only record of its booth), and that is what
  // counts here, exactly as in its own `handover()`: a sale cancelled later was still collected.
  const withEvent = new Set<string>();
  for (const e of saleEvents) {
    if (e.bookingId) withEvent.add(e.bookingId);
    const d = rec(e.data);
    if (!inDay(str(d.day) || base.dayAt(new Date(e.createdAt)))) continue;
    const h = hand(e.operatorId, e.boothId);
    h.count++;
    const method = str(d.method);
    if (method === "cash" || method === "upi" || method === "card" || method === "split") {
      const paise = P(typeof d.total === "number" ? d.total : 0);
      h.salesP += paise;
      collect(h, method, paise, typeof d.cashPart === "number" ? d.cashPart : null);
    } else h.compP += P(typeof d.value === "number" ? d.value : 0); // given away at list price: never in the money columns
  }
  // Sales recorded in the host console (no staff-portal event): read from the booking itself.
  for (const b of counted) {
    if (sourceOf(b) !== "counter" || !b.createdBy || withEvent.has(b.id)) continue;
    if (!inDay(base.dayAt(new Date(b.createdAt)))) continue;
    const method = methodOf(b);
    if (method === "complimentary") {
      const h = hand(b.createdBy, null);
      h.count++;
      h.compP += valueP(b);
      continue;
    }
    if (method !== "cash" && method !== "upi" && method !== "card" && method !== "split") continue; // pay-later: nothing was taken
    const paise = valueP(b) - P(b.amountDue ?? 0);
    if (paise <= 0) continue;
    const h = hand(b.createdBy, null);
    h.count++;
    h.salesP += paise;
    collect(h, method, paise, b.cashPart);
  }

  // ---- Food billing counter ------------------------------------------------
  // A bill counts on the day it was made: the money with the operator who took it (at the counter), each
  // part with the stall that cooked it. A cancelled bill is taken back out on the day it was cancelled,
  // from the operator who handed the money back.
  const fc = { bills: 0, cancelled: 0, revenueP: 0, gstP: 0, discountP: 0, methods: new Map<string, { p: number; count: number }>() };
  const foodFold = (bill: (typeof foodBills)[number], sign: 1 | -1, operatorId: string) => {
    const totalP = P(bill.total);
    const h = hand(operatorId, bill.boothId);
    if (sign === 1) h.count++;
    h.foodP += sign * totalP;
    for (const part of partsP(bill.method, bill.cashPart, totalP)) {
      collect(h, part.method, sign * part.p);
      const m = fc.methods.get(part.method) ?? { p: 0, count: 0 };
      m.p += sign * part.p;
      if (sign === 1) m.count++;
      fc.methods.set(part.method, m);
    }
    fc.revenueP += sign * totalP;
    for (const part of bill.parts) {
      const b = boothOf(part.boothId);
      if (sign === 1) b.charges++;
      b.revenueP += sign * P(part.total);
      b.gstP += sign * P(part.tax?.gst ?? 0);
      b.discountP += sign * P(part.discount?.amount ?? 0);
      fc.gstP += sign * P(part.tax?.gst ?? 0);
      fc.discountP += sign * P(part.discount?.amount ?? 0);
      for (const it of part.items) {
        const cur = b.items.get(it.name) ?? { qty: 0, p: 0 };
        cur.qty += sign * it.qty;
        cur.p += sign * P(it.unitPrice * it.qty);
        b.items.set(it.name, cur);
      }
    }
  };
  for (const bill of foodBills) {
    if (inDay(bill.day)) {
      fc.bills++;
      foodFold(bill, 1, bill.operatorId);
    }
    if (bill.refund && inDay(bill.refund.day)) {
      fc.cancelled++;
      foodFold(bill, -1, bill.refund.operatorId);
    }
  }

  // ---- Gate series (QR admits and card taps are both in by now) -------------
  const cardEntry = tappedByDay.size > 0 || loadedByDay.size > 0;
  const gateByDay: FestivalStats["gate"]["byDay"] = days.map((d) => ({
    day: d.day,
    label: d.label,
    admitted: admittedByDay.get(d.day) ?? 0,
    expected: expectedByDay.get(d.day) ?? 0,
    ...(cardEntry ? { byCard: tappedByDay.get(d.day) ?? 0, loadedOnCards: loadedByDay.get(d.day) ?? 0 } : {}),
  }));
  const hourKeys = [...hours.keys()].sort((a, b) => HOUR_ORDER(a) - HOUR_ORDER(b));
  const byHour: FestivalStats["gate"]["byHour"] = [];
  if (hourKeys.length) for (let i = HOUR_ORDER(hourKeys[0]); i <= HOUR_ORDER(hourKeys[hourKeys.length - 1]); i++) byHour.push({ hour: (i + 6) % 24, admitted: hours.get((i + 6) % 24) ?? 0 });

  const names = await operatorNames(base, [...hands.values()].map((h) => h.operatorId));
  const boothById = new Map(base.booths.map((b) => [b.id, b]));
  const operators: OpsHandoverRow[] = [...hands.values()]
    .filter((h) => h.cashP || h.upiP || h.cardP || h.compP || h.salesP || h.foodP)
    .map((h) => ({
      operatorId: h.operatorId,
      operatorName: names.get(h.operatorId) ?? null,
      boothId: h.boothId,
      boothName: h.boothId ? boothById.get(h.boothId)?.name ?? "Removed booth" : null,
      cash: R(h.cashP),
      upi: R(h.upiP),
      card: R(h.cardP),
      complimentary: R(h.compP),
      counterSales: R(h.salesP),
      ...(h.foodP ? { foodSales: R(h.foodP) } : {}),
      count: h.count,
    }))
    .sort((a, b) => (a.operatorName ?? "~").localeCompare(b.operatorName ?? "~") || a.operatorId.localeCompare(b.operatorId) || (a.boothName ?? "").localeCompare(b.boothName ?? ""));

  const boothRow = (id: string, name: string, type: BoothType, vendor: Booth["vendor"] = null): FestivalStats["booths"][number] => {
    const a = boothAgg.get(id);
    const topItems = [...(a?.items ?? [])]
      .map(([n, v]) => ({ name: n, qty: v.qty, revenue: R(v.p) }))
      .filter((i) => i.qty > 0)
      .sort((x, y) => y.revenue - x.revenue || y.qty - x.qty || x.name.localeCompare(y.name))
      .slice(0, 8);
    return { boothId: id, name, type, vendorName: vendor?.businessName ?? null, gstin: vendor?.gstin ?? null, charges: a?.charges ?? 0, revenue: R(a?.revenueP ?? 0), gst: R(a?.gstP ?? 0), discounts: R(a?.discountP ?? 0), topups: R(a?.topupsP ?? 0), admits: a?.admits ?? 0, topItems };
  };
  const booths = base.booths.map((b) => boothRow(b.id, b.name, b.type, b.vendor));
  for (const id of boothAgg.keys()) {
    if (boothById.has(id)) continue;
    const row = boothRow(id, id ? "Removed booth" : "No booth", "desk");
    if (row.charges || row.revenue || row.gst || row.topups || row.admits) booths.push(row);
  }

  const gateShown = gateByDay.filter((d) => inDay(d.day));
  const methodOrder = ["cash", "upi", "card", "complimentary"];
  const methodRank = (m: string) => (methodOrder.includes(m) ? methodOrder.indexOf(m) : methodOrder.length);
  return {
    generatedAt: now.toISOString(),
    day,
    days,
    today: base.dayAt(now),
    sales: {
      revenue: R(revenueP),
      orders: orders.size,
      online: R(onlineP),
      counter: R(revenueP - onlineP - importedP),
      imported: R(importedP),
      byItem: [...byItem.values()]
        .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || b.p - a.p || a.name.localeCompare(b.name))
        .map(({ p, on, co, im, ...row }) => ({ ...row, revenue: R(p), online: R(on), counter: R(co), imported: R(im) })),
      byDay: salesByDay,
      byMethod: [...byMethod].map(([method, m]) => ({ method, amount: R(m.p), count: m.orders.size })).sort((a, b) => b.amount - a.amount || a.method.localeCompare(b.method)),
      passTiers: base.tickets.filter((t) => t.kind === "pass").map((t) => ({ id: t.id, name: t.name, sold: passSold.get(t.id) ?? 0, qty: t.qty })),
    },
    gate: {
      admitted: gateShown.reduce((s, d) => s + d.admitted, 0),
      expected: gateShown.reduce((s, d) => s + d.expected, 0),
      byCard: [...tappedByDay].reduce((s, [d, n]) => s + (inDay(d) ? n : 0), 0),
      loadedOnCards: [...loadedByDay].reduce((s, [d, n]) => s + (inDay(d) ? n : 0), 0),
      byDay: gateByDay,
      byHour,
    },
    addons: [...addons.values()],
    wallet: {
      cardsIssued: cards.filter((c) => inDay(base.dayAt(new Date(c.issuedAt)))).length,
      cardFees: R(w.cardFeesP),
      loaded: R(w.loadedP),
      complimentary: R(w.compP),
      spent: R(w.spentP),
      refunded: R(w.refundedP),
      unspent: R(w.unspentP),
      byMethod: [...loadMethods]
        .map(([method, m]) => ({ method, amount: R(m.p), count: m.count }))
        .sort((a, b) => methodRank(a.method) - methodRank(b.method) || a.method.localeCompare(b.method)),
      byDay: days.map((d) => ({ day: d.day, label: dayLabel(d.day), loaded: R(walletDay.get(d.day)?.loadedP ?? 0), spent: R(walletDay.get(d.day)?.spentP ?? 0) })),
    },
    ...(foodBills.length || base.booths.some((b) => b.type === "billing")
      ? {
          foodCounter: {
            bills: fc.bills,
            cancelled: fc.cancelled,
            revenue: R(fc.revenueP),
            gst: R(fc.gstP),
            discounts: R(fc.discountP),
            byMethod: [...fc.methods].map(([method, m]) => ({ method, amount: R(m.p), count: m.count })).sort((a, b) => methodRank(a.method) - methodRank(b.method)),
          },
        }
      : {}),
    booths,
    operators,
    extras: {
      adjustments: R(w.adjustP),
      cardCredits: [...credits.values()].sort((a, b) => a.label.localeCompare(b.label)),
    },
  };
}

/**
 * The same stats with every rupee figure zeroed, for people who may see counts but not money
 * (host managers, as in the rest of the console). Counts, units and names are kept. Screens must
 * hide the money columns as well: a zero here means "not shown", not "nothing sold".
 */
export function hideMoney(s: FestivalStatsResult): FestivalStatsResult {
  return {
    ...s,
    sales: {
      ...s.sales,
      revenue: 0,
      online: 0,
      counter: 0,
      imported: 0,
      byItem: s.sales.byItem.map((i) => ({ ...i, revenue: 0, online: 0, counter: 0, imported: 0 })),
      byDay: s.sales.byDay.map((d) => ({ ...d, revenue: 0 })),
      byMethod: s.sales.byMethod.map((m) => ({ ...m, amount: 0 })),
    },
    wallet: {
      ...s.wallet,
      cardFees: 0,
      loaded: 0,
      complimentary: 0,
      spent: 0,
      refunded: 0,
      unspent: 0,
      byMethod: s.wallet.byMethod.map((m) => ({ ...m, amount: 0 })),
      byDay: s.wallet.byDay.map((d) => ({ ...d, loaded: 0, spent: 0 })),
    },
    booths: s.booths.map((b) => ({ ...b, revenue: 0, gst: 0, discounts: 0, topups: 0, topItems: b.topItems.map((i) => ({ ...i, revenue: 0 })) })),
    ...(s.foodCounter ? { foodCounter: { ...s.foodCounter, revenue: 0, gst: 0, discounts: 0, byMethod: s.foodCounter.byMethod.map((m) => ({ ...m, amount: 0 })) } } : {}),
    operators: s.operators.map((o) => ({ ...o, cash: 0, upi: 0, card: 0, complimentary: 0, counterSales: 0, ...(o.foodSales !== undefined ? { foodSales: 0 } : {}) })),
    extras: { ...s.extras, adjustments: 0 },
  };
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------

export interface FestivalAuditFilter {
  day?: string | null;
  /** An exact row kind (`charge`, `admit`, `setup.prices` …), a prefix (`setup`), or one of `AUDIT_GROUPS`. */
  kind?: string | null;
  boothId?: string | null;
  operatorId?: string | null;
  /** Card number, booking code or guest phone. */
  q?: string | null;
  limit?: number;
  offset?: number;
  /** false = leave rupee amounts out of `amount` and `summary` (host managers). Default true. */
  money?: boolean;
}

const LEDGER_TYPES: LedgerType[] = ["card_fee", "topup", "comp_topup", "charge", "credit_load", "credit_use", "refund", "transfer_in", "transfer_out", "adjust"];
const REDEMPTION_KINDS: Redemption["kind"][] = ["admit", "load_card", "use"];
/**
 * Row kinds the log gives ledger rows on an entry purse (entry on the card), instead of their ledger type:
 * `entry_tap` = a gate tap that let people in (`credit_use`), `entry_load` = entry put on a card (`credit_load`).
 * A refund of a tap stays `refund`.
 */
const ENTRY_KINDS: Partial<Record<LedgerType, string>> = { credit_use: "entry_tap", credit_load: "entry_load" };
/** The "Type" choices on the activity log, each a set of row kinds. */
export const AUDIT_GROUPS: Record<string, { label: string; match: (kind: string) => boolean }> = {
  topups: { label: "Top-ups", match: (k) => k === "topup" || k === "comp_topup" },
  charges: { label: "Charges", match: (k) => k === "charge" },
  refunds: { label: "Refunds", match: (k) => k === "refund" || k === "food_refund" },
  // Let in: by the ticket QR, or by tapping a card that holds today's entry.
  admissions: { label: "Admissions", match: (k) => k === "admit" || k === "entry_tap" },
  // Credits moved onto cards (entry included: "Entry put on card") and used from cards or the QR. Not gate taps: those are admissions.
  credits: { label: "Credits", match: (k) => ["load_card", "use", "credit_load", "credit_use", "entry_load"].includes(k) },
  sales: { label: "Counter sales", match: (k) => k === "sale" },
  cards: { label: "Cards", match: (k) => k.startsWith("card") || k === "transfer_in" || k === "transfer_out" || k === "adjust" },
  setup: { label: "Setup changes", match: (k) => k.startsWith("setup.") },
};
const kindMatcher = (kind: string | null | undefined): ((k: string) => boolean) => {
  if (!kind) return () => true;
  const group = AUDIT_GROUPS[kind];
  return group ? group.match : (k) => k === kind || k.startsWith(`${kind}.`);
};

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", split: SPLIT_LABEL, complimentary: "Complimentary", online: "Online", pay_later: "Pay later", free: "Free", elsewhere: "Paid where sold" };
const itemsText = (items: { name: string; qty: number }[] | null | undefined) => (items?.length ? items.map((i) => `${i.qty} × ${i.name}`).join(", ") : "");
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(rec) : []);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const some = (parts: string[], max = 3) => (parts.length > max ? `${parts.slice(0, max).join("; ")}; +${parts.length - max} more` : parts.join("; "));

/**
 * A plain-language line for an ops event. Knows the kinds the staff portal (`card_issued`,
 * `card_blocked`, `card_unblocked`, `card_replaced`, `sale`) and the setup screens (`setup.*`, with
 * `before` / `after` or `changed` / `added` / `removed` lists in `data`) write; anything else falls
 * back to `data.summary` or the kind in words.
 */
function eventSummary(e: OpsEvent, money: boolean): string {
  const d = rec(e.data);
  const inr = (v: unknown) => (typeof v === "number" && money ? formatINR(v, { free: "₹0" }) : "");
  const change = (label: string, before: unknown, after: unknown) => {
    const b = rec(before);
    const a = rec(after);
    if (typeof b.price === "number" && typeof a.price === "number" && b.price !== a.price) return `Price changed: ${label}${money ? ` ${inr(b.price)} → ${inr(a.price)}` : ""}`;
    if (typeof b.counterPrice !== "undefined" && b.counterPrice !== a.counterPrice && (typeof a.counterPrice === "number" || typeof b.counterPrice === "number"))
      return `Counter price changed: ${label}${money ? ` ${typeof b.counterPrice === "number" ? inr(b.counterPrice) : "same as online"} → ${typeof a.counterPrice === "number" ? inr(a.counterPrice) : "same as online"}` : ""}`;
    if (typeof b.qty === "number" && typeof a.qty === "number" && b.qty !== a.qty) return `Quantity changed: ${label} ${b.qty} → ${a.qty}`;
    if (typeof b.active === "boolean" && typeof a.active === "boolean" && b.active !== a.active) return `${label} switched ${a.active ? "on" : "off"}`;
    if (str(b.name) && str(a.name) && b.name !== a.name) return `Renamed: ${str(b.name)} → ${str(a.name)}`;
    return `Changed: ${label}`;
  };
  const priceLists = () => {
    const parts = [
      ...list(d.changed).map((c) => change(str(c.label) || "an item", c.before, c.after)),
      ...list(d.added).map((c) => join(`Added: ${str(c.label) || "an item"}`, inr(rec(c.after).price)).replace(" · ", " ")),
      ...list(d.removed).map((c) => `Removed: ${str(c.label) || "an item"}`),
    ];
    return parts.length ? some(parts) : "";
  };
  switch (e.kind) {
    case "card_issued":
      return join(`Card issued${str(d.uid) ? ` ${str(d.uid)}` : ""}`, typeof d.feeCollected === "number" && d.feeCollected > 0 && money ? `fee ${inr(d.feeCollected)}` : "");
    case "card_blocked":
      return `Card blocked${str(d.uid) ? ` ${str(d.uid)}` : ""}`;
    case "card_unblocked":
      return `Card unblocked${str(d.uid) ? ` ${str(d.uid)}` : ""}`;
    case "card_replaced":
      return `Card replaced${str(d.oldUid) && str(d.newUid) ? `: ${str(d.oldUid)} → ${str(d.newUid)}` : ""}`;
    case "setup.enabled":
      return "Multi-day event switched on";
    case "setup.disabled":
      return "Multi-day event switched off";
    case "setup.wallet": {
      const b = rec(d.before);
      const a = rec(d.after);
      const parts = [
        b.enabled !== a.enabled ? `tap cards switched ${a.enabled ? "on" : "off"}` : "",
        b.cardFee !== a.cardFee ? `card fee${money ? ` ${inr(b.cardFee)} → ${inr(a.cardFee)}` : " changed"}` : "",
        b.minTopup !== a.minTopup || b.maxTopup !== a.maxTopup || b.maxBalance !== a.maxBalance ? "top-up limits changed" : "",
      ].filter(Boolean);
      return `Wallet settings changed${parts.length ? `: ${parts.join(", ")}` : ""}`;
    }
    case "setup.day_ends": {
      const at = (v: unknown) => (Number(rec(v).dayEndsMins) ? formatMins(Number(rec(v).dayEndsMins), { compact: true }) : "midnight");
      return `Day ends at ${at(d.after)} (was ${at(d.before)})`;
    }
    case "setup.prices":
      return priceLists() || "Tickets and add-ons changed";
    case "setup.passes":
      return priceLists() || (d.orderBefore ? "Pass tiers reordered" : "Passes changed");
    case "setup.booth":
    case "setup.menu":
    case "setup.staff": {
      const b = rec(d.before);
      const a = rec(d.after);
      const what = e.kind === "setup.booth" ? "Booth" : e.kind === "setup.menu" ? "Menu item" : "Staff";
      const name = str(a.name) || str(b.name) || str(a.phone) || str(b.phone) || "";
      const where = e.kind === "setup.menu" && str(d.booth) ? ` at ${str(d.booth)}` : "";
      if (d.action === "added_many") return `${Number(d.count) || 0} menu items added${where}`;
      if (d.action === "added" || d.action === "added_back") return join(`${what} added: ${name}${where}`, e.kind === "setup.menu" ? inr(a.price) : "");
      if (d.action === "removed") return `${what} removed: ${name}${where}`;
      if (e.kind === "setup.staff") return `Staff changed: ${name}${JSON.stringify(b.permissions) !== JSON.stringify(a.permissions) ? " (permissions)" : JSON.stringify(b.boothIds) !== JSON.stringify(a.boothIds) ? " (booths)" : ""}`;
      if (e.kind === "setup.booth" && JSON.stringify(b.vendor ?? null) !== JSON.stringify(a.vendor ?? null)) return `Vendor details changed: ${name}`;
      return change(`${name}${where}`, b, a);
    }
  }
  // Food-counter events carry rupee figures in their summary: people who see counts only get the line without them.
  if (!money && e.kind === "food_discount") return `Discount by hand on food bill #${d.billNo ?? "?"}${str(d.note) ? ` · ${str(d.note)}` : ""}`;
  if (!money && e.kind === "food_refund") return `Food bill #${d.billNo ?? "?"} cancelled${str(d.note) ? ` · ${str(d.note)}` : ""}`;
  if (str(d.summary)) return str(d.summary);
  const words = e.kind.replace(/^setup\./, "setup: ").replace(/[._]/g, " ").trim();
  return join(words.charAt(0).toUpperCase() + words.slice(1), str(d.label) || str(d.name) || str(d.uid));
}

interface AuditData {
  base: Base;
  bookings: Booking[];
  bookingById: Map<string, Booking>;
  cardById: Map<string, WalletCard>;
}

/** One merged, newest-first timeline of everything that happened at the event. */
export async function festivalAudit(listingId: string, filter: FestivalAuditFilter = {}): Promise<FestivalAuditRow[]> {
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 50) || 50, 1), 500);
  const offset = Math.max(Math.trunc(filter.offset ?? 0) || 0, 0);
  const need = offset + limit;
  const money = filter.money !== false;
  const day = parseDay(filter.day);
  const boothId = filter.boothId || undefined;
  const operatorId = filter.operatorId || undefined;
  const wants = kindMatcher(filter.kind);

  const base = await loadBase(listingId);
  const [bookings, cards] = await Promise.all([repo.bookings.listForTargets([listingId], []), repo.festival.cards.listByListing(listingId)]);
  const data: AuditData = { base, bookings, bookingById: new Map(bookings.map((b) => [b.id, b])), cardById: new Map(cards.map((c) => [c.id, c])) };

  // Search: resolve the text to cards and bookings first, then keep rows that touch any of them.
  let scope: { cards: Set<string>; bookings: Set<string> } | null = null;
  const q = filter.q?.trim() ?? "";
  if (q) {
    const uid = normaliseCardUid(q);
    const code = q.toUpperCase().replace(/^LOCAL:/, "").replace(/[^A-Z0-9]/g, "");
    const digits = q.replace(/\D/g, "");
    const hitBookings = new Set(bookings.filter((b) => (code.length >= 3 && b.code.toUpperCase().includes(code)) || (digits.length >= 4 && (b.attendee?.phone ?? "").includes(digits))).map((b) => b.id));
    const hitCards = new Set(cards.filter((c) => (uid.length >= 3 && c.uid.includes(uid)) || (digits.length >= 4 && (c.holderPhone ?? "").includes(digits)) || (c.bookingId && hitBookings.has(c.bookingId))).map((c) => c.id));
    scope = { cards: hitCards, bookings: hitBookings };
  }
  const inScopeRow = (row: { cardId: string | null; bookingId: string | null }) => !scope || (!!row.cardId && scope.cards.has(row.cardId)) || (!!row.bookingId && scope.bookings.has(row.bookingId));
  const nothing = scope !== null && scope.cards.size + scope.bookings.size === 0;
  const narrow = scope !== null && scope.cards.size + scope.bookings.size <= 12;

  /** Newest `need` rows of one table under the filters; a search runs one indexed query per matched card / booking when there are few. */
  async function fetchRows<Row extends { id: string; createdAt: string; cardId: string | null; bookingId: string | null }>(run: (f: { cardId?: string; bookingId?: string; limit?: number }) => Promise<Row[]>): Promise<Row[]> {
    if (nothing) return [];
    if (!scope) return run({ limit: need });
    if (!narrow) return (await run({})).filter(inScopeRow);
    const parts = await Promise.all([...[...scope.cards].map((cardId) => run({ cardId, limit: need })), ...[...scope.bookings].map((bookingId) => run({ bookingId, limit: need }))]);
    return [...new Map(parts.flat().map((r) => [r.id, r])).values()];
  }

  // A ledger type is fetched when the filter wants it as itself or as its entry kind. When it wants only
  // one of the two, rows are picked after reading, so the query can't stop at `need` rows (it could fill up
  // with the unwanted ones): those types are read without a limit.
  const auditKind = (l: LedgerEntry) => (base.entryPurse(l.purse) && ENTRY_KINDS[l.type]) || l.type;
  const ledgerTypes = LEDGER_TYPES.filter((t) => wants(t) || (!!ENTRY_KINDS[t] && wants(ENTRY_KINDS[t]!)));
  const split = ledgerTypes.some((t) => !!ENTRY_KINDS[t] && wants(t) !== wants(ENTRY_KINDS[t]!));
  const redemptionKinds = REDEMPTION_KINDS.filter(wants);
  const [ledger, redemptions, events] = await Promise.all([
    ledgerTypes.length
      ? fetchRows(async (f) => {
          const rows = await repo.festival.ledger.listByListing(listingId, { day: day ?? undefined, boothId, operatorId, types: ledgerTypes.length === LEDGER_TYPES.length ? undefined : ledgerTypes, ...f, ...(split ? { limit: undefined } : {}) });
          return split ? rows.filter((l) => wants(auditKind(l))) : rows;
        })
      : [],
    redemptionKinds.length
      ? fetchRows(async (f) => (await repo.festival.redemptions.listByListing(listingId, { day: day ?? undefined, boothId, operatorId, kind: redemptionKinds.length === 1 ? redemptionKinds[0] : undefined, ...f })).filter((r) => redemptionKinds.includes(r.kind)))
      : [],
    nothing ? [] : repo.festival.opsEvents.listByListing(listingId, { operatorId }),
  ]);
  const shownEvents = events.filter((e) => wants(e.kind) && e.kind !== "sale" && (!boothId || e.boothId === boothId) && (!day || base.dayAt(new Date(e.createdAt)) === day) && inScopeRow(e));
  // A counter sale is listed once: from its booking, with the booth its `sale` event recorded. One
  // that was cancelled afterwards stays in the log (the event is permanent) and says so.
  const saleBooth = new Map<string, string | null>();
  for (const e of events) if (e.kind === "sale" && e.bookingId) saleBooth.set(e.bookingId, e.boothId);
  const sales = wants("sale") && !nothing
    ? bookings.filter(
        (b) =>
          sourceOf(b) === "counter" && (ENTITLED.includes(b.status) || saleBooth.has(b.id)) && (!operatorId || b.createdBy === operatorId) && (!boothId || saleBooth.get(b.id) === boothId) && (!day || base.dayAt(new Date(b.createdAt)) === day) && (!scope || scope.bookings.has(b.id)),
      )
    : [];

  // Moving a credit onto a card writes a ledger row and a ticket redemption for the same request: list it once.
  const loadedOnLedger = new Set(ledger.filter((l) => l.type === "credit_load" && l.requestId).map((l) => l.requestId as string));
  type Entry = { at: string; id: string; build: (ents: Map<string, Entitlement>) => FestivalAuditRow; operatorId: string | null; cardId: string | null; bookingId: string | null };
  const label = itemLabels(base);
  const entries: Entry[] = [
    ...ledger.map((l) => ({ at: l.createdAt, id: `l:${l.id}`, operatorId: l.operatorId, cardId: l.cardId, bookingId: l.bookingId, build: () => ledgerAuditRow(data, l, money, label) })),
    ...redemptions
      .filter((r) => !(r.kind === "load_card" && r.requestId && loadedOnLedger.has(r.requestId)))
      .map((r) => ({ at: r.createdAt, id: `r:${r.id}`, operatorId: r.operatorId, cardId: r.cardId, bookingId: r.bookingId, build: (ents: Map<string, Entitlement>) => redemptionAuditRow(data, r, ents) })),
    ...shownEvents.map((e) => ({ at: e.createdAt, id: `e:${e.id}`, operatorId: e.operatorId, cardId: e.cardId, bookingId: e.bookingId, build: () => eventAuditRow(data, e, money) })),
    ...sales.map((b) => ({ at: b.createdAt, id: `b:${b.id}`, operatorId: b.createdBy ?? null, cardId: null, bookingId: b.id, build: () => saleAuditRow(data, b, saleBooth.get(b.id) ?? null, money) })),
  ];
  entries.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime() || a.id.localeCompare(b.id));
  const page = entries.slice(offset, offset + limit);

  // Redemptions name the thing admitted / loaded: read the entitlements of this page's bookings, in one query.
  const pageRedemptions = redemptions.filter((r) => page.some((p) => p.id === `r:${r.id}`));
  const ents = pageRedemptions.length ? await repo.festival.entitlements.byBookings([...new Set(pageRedemptions.map((r) => r.bookingId))]) : [];
  // The guest's member tags: the organiser's tags read once, matched by the card holder's or the booking's number.
  const pageCards = page.map((p) => (p.cardId ? data.cardById.get(p.cardId) : undefined)).filter((c): c is WalletCard => !!c);
  const bookingOfEntry = (p: Entry) => data.bookingById.get(p.bookingId ?? (p.cardId ? data.cardById.get(p.cardId)?.bookingId ?? "" : "")) ?? null;
  const pageBookings = page.map(bookingOfEntry).filter((b): b is Booking => !!b);
  const [names, tags, accounts] = await Promise.all([
    operatorNames(base, page.map((p) => p.operatorId).filter((x): x is string => !!x)),
    page.some((p) => p.cardId || p.bookingId) ? tagsByPhone(base.listing.hostId) : Promise.resolve(new Map<string, string[]>()),
    accountPhones(accountsToLook(pageBookings, pageCards)),
  ]);
  const entById = new Map(ents.map((e) => [e.id, e]));
  return page.map((p) => {
    const row = p.build(entById);
    const memberTags = tagsOf(tags, cardPhone(p.cardId ? data.cardById.get(p.cardId) : null, accounts, bookingOfEntry(p)));
    return { ...row, id: p.id, operatorName: p.operatorId ? names.get(p.operatorId) ?? null : null, ...(memberTags.length ? { memberTags } : {}) };
  });
}

const boothName = (d: AuditData, id: string | null) => (id ? d.base.booths.find((b) => b.id === id)?.name ?? "Removed booth" : null);
const codeOf = (d: AuditData, bookingId: string | null, cardId: string | null) => {
  const id = bookingId ?? (cardId ? d.cardById.get(cardId)?.bookingId ?? null : null);
  return id ? d.bookingById.get(id)?.code ?? null : null;
};

function purseText(d: AuditData, purse: string, label: (k: string, sessionId?: string | null) => string) {
  const p = parsePurse(purse);
  if (p.cash) return "";
  return join(label(p.itemKey, p.sessionId), p.sessionId ? d.base.sessionById.get(p.sessionId)?.label : "");
}

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
/** What a credit load cost the guest, when they paid for it ("₹150 each"); nothing for pass credits or without money. */
const loadPrice = (l: LedgerEntry, money: boolean) => {
  const unit = l.items?.[0]?.unitPrice ?? 0;
  return money && unit > 0 ? `${formatINR(unit, { free: "₹0" })}${Math.abs(l.amount) > 1 ? " each" : ""}` : "";
};

function ledgerAuditRow(d: AuditData, l: LedgerEntry, money: boolean, label: (k: string) => string): FestivalAuditRow {
  const cash = l.purse === CASH_PURSE;
  const inr = (n: number) => (money ? ` ${formatINR(Math.abs(n), { free: "₹0" })}` : "");
  const units = `${Math.abs(l.amount)} × ${purseText(d, l.purse, label)}`;
  const method = l.method === "split" && money ? splitWords(l.cashPart, l.collected) : l.method ? METHOD[l.method] ?? l.method : "";
  const entry = d.base.entryPurse(l.purse);
  const entryDay = entry ? d.base.sessionById.get(entry.sessionId)?.label : "";
  let summary: string;
  if (entry && (l.type === "credit_use" || l.type === "credit_load" || l.type === "refund")) {
    const kind = ENTRY_KINDS[l.type] ?? l.type;
    const n = Math.abs(l.amount);
    summary =
      l.type === "credit_use" ? join("Entry by card", people(n), entryDay)
      : l.type === "credit_load" ? join("Entry put on card", people(n), entryDay, loadPrice(l, money))
      : join("Entry by card reversed", people(n), entryDay);
    return { id: l.id, at: l.createdAt, kind, summary, orderNo: l.orderNo, amount: null, method: l.method, boothName: boothName(d, l.boothId), operatorName: null, cardUid: d.cardById.get(l.cardId)?.uid ?? null, bookingCode: codeOf(d, l.bookingId, l.cardId), note: l.note };
  }
  switch (l.type) {
    case "topup":
      summary = join(`Topped up${inr(l.amount)}`, method);
      break;
    case "comp_topup":
      summary = `Complimentary top-up${inr(l.amount)}`;
      break;
    case "card_fee":
      summary = join(`Card fee${inr(l.collected)}`, method);
      break;
    case "charge":
      summary = join(`Charged${inr(l.amount)}`, itemsText(l.items));
      break;
    case "refund":
      summary = cash ? join(`Refunded${inr(l.amount)}`, itemsText(l.items)) : `Gave back ${units}`;
      break;
    case "credit_load":
      summary = join(`Loaded ${units} onto card`, loadPrice(l, money));
      break;
    case "credit_use":
      summary = `Used ${units} from card`;
      break;
    case "transfer_out":
      summary = cash ? `Moved${inr(l.amount)} to the replacement card`.replace("Moved to", "Moved balance to") : `Moved ${units} to the replacement card`;
      break;
    case "transfer_in":
      summary = cash ? `Received${inr(l.amount)} from the replaced card`.replace("Received from", "Received balance from") : `Received ${units} from the replaced card`;
      break;
    default:
      summary = cash ? `Balance adjusted${money ? ` ${l.amount >= 0 ? "+" : "−"}${formatINR(Math.abs(l.amount), { free: "₹0" })}` : ""}` : `Credits adjusted: ${l.amount >= 0 ? "+" : "−"}${units}`;
  }
  // `amount` is rupees only: units of an item purse are never reported as money.
  const amount = !money ? null : l.type === "card_fee" ? l.collected : cash ? l.amount : null;
  if (l.orderNo != null) summary = `#${l.orderNo} · ${summary}`;
  return { id: l.id, at: l.createdAt, kind: l.type, summary, orderNo: l.orderNo, amount, method: l.method, boothName: boothName(d, l.boothId), operatorName: null, cardUid: d.cardById.get(l.cardId)?.uid ?? null, bookingCode: codeOf(d, l.bookingId, l.cardId), note: l.note };
}

function redemptionAuditRow(d: AuditData, r: Redemption, ents: Map<string, Entitlement>): FestivalAuditRow {
  const e = ents.get(r.entitlementId);
  const dayLabel = e?.sessionId ? d.base.sessionById.get(e.sessionId)?.label : "";
  const what = e ? join(e.label, dayLabel) : "";
  const summary =
    r.kind === "admit" ? join(`Admitted ${r.qty}`, what)
    : r.kind === "load_card" ? (e?.kind === "entry" ? join("Entry put on card", people(r.qty), dayLabel) : `Loaded ${r.qty} × ${what || "credit"} onto card`)
    : `Used ${r.qty} × ${what || "credit"} from the ticket QR`;
  return { id: r.id, at: r.createdAt, kind: r.kind, summary, amount: null, method: null, boothName: boothName(d, r.boothId), operatorName: null, cardUid: r.cardId ? d.cardById.get(r.cardId)?.uid ?? null : null, bookingCode: codeOf(d, r.bookingId, null), note: null };
}

function eventAuditRow(d: AuditData, e: OpsEvent, money: boolean): FestivalAuditRow {
  const note = rec(e.data).note;
  return { id: e.id, at: e.createdAt, kind: e.kind, summary: eventSummary(e, money), amount: null, method: null, boothName: boothName(d, e.boothId), operatorName: null, cardUid: e.cardId ? d.cardById.get(e.cardId)?.uid ?? null : null, bookingCode: codeOf(d, e.bookingId, e.cardId), note: typeof note === "string" && note ? note : null };
}

function saleAuditRow(d: AuditData, b: Booking, boothId: string | null, money: boolean): FestivalAuditRow {
  const value = R(valueP(b));
  const method = methodOf(b);
  return {
    id: b.id,
    at: b.createdAt,
    kind: "sale",
    summary: join(`Counter sale${money ? ` ${formatINR(value, { free: "₹0" })}` : ""}`, METHOD[method] ?? method, itemsText(b.items.map((i) => ({ name: i.label, qty: i.qty }))), !ENTITLED.includes(b.status) && `later ${b.status === "refunded" ? "refunded" : "cancelled"}`),
    amount: money ? value : null,
    method,
    boothName: boothName(d, boothId),
    operatorName: null,
    cardUid: null,
    bookingCode: b.code,
    note: b.notes ?? null,
  };
}

// ---------------------------------------------------------------------------
// CSV exports
// ---------------------------------------------------------------------------

export const FESTIVAL_EXPORTS = ["ledger", "admissions", "sales", "handover", "food"] as const;
export type FestivalExport = (typeof FESTIVAL_EXPORTS)[number];

/** Free text in a spreadsheet: a leading = + - @ would be run as a formula, so it is shown as text. */
const text = (v: string | null | undefined) => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v ?? "");
const csv = (rows: (string | number | null)[][]) => rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
/** IST wall clock, "YYYY-MM-DD HH:MM:SS". */
const istStamp = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 19).replace("T", " ");

/**
 * A CSV for one of the four exports. `money: false` (host managers) drops the rupee columns from
 * `sales`; `ledger` and `handover` are money reports and are refused outright.
 */
export async function festivalExportCsv(listingId: string, what: FestivalExport, opts: { day?: string | null; money?: boolean } = {}, now: Date = new Date()): Promise<string> {
  const day = parseDay(opts.day);
  const money = opts.money !== false;
  if (!money && (what === "ledger" || what === "handover" || what === "food")) throw forbidden("Only the owner can export money reports");

  // Food-counter bills, one row per stall on each bill: what a vendor is owed is the sum of their rows.
  if (what === "food") {
    const base = await loadBase(listingId);
    const bills = (await repo.festival.foodBills.listByListing(listingId)).filter((b) => !day || b.day === day || b.refund?.day === day);
    const names = await operatorNames(base, bills.flatMap((b) => [b.operatorId, ...(b.refund ? [b.refund.operatorId] : [])]));
    const boothName = (id: string) => base.booths.find((b) => b.id === id)?.name ?? "Removed booth";
    const head = ["Time (IST)", "Day", "Bill no.", "Counter", "Billed by", "Guest", "Mobile", "Paid by", "Stall", "Stall order no.", "Items", "Menu price", "Discount", "Discount name", "GST", "Stall total", "Status", "Cancelled at (IST)", "Cancelled by", "Reason", "Remark"];
    const rows = bills.flatMap((b) =>
      b.parts.map((p) => [
        istStamp(b.createdAt), b.day, b.billNo, text(boothName(b.boothId)), text(names.get(b.operatorId) ?? b.operatorId), text(b.guestName ?? ""), b.phone ?? "", b.method === "split" ? splitWords(b.cashPart, b.total) : METHOD[b.method] ?? b.method,
        text(p.boothName || boothName(p.boothId)), p.orderNo, text(itemsText(p.items)), p.listed, p.discount?.amount ?? 0, text(p.discount ? (b.manual ? `By hand: ${b.manual.note}` : p.discount.name) : ""), p.tax?.gst ?? 0, p.total,
        b.refund ? "Cancelled" : "Paid", b.refund ? istStamp(b.refund.at) : "", b.refund ? text(names.get(b.refund.operatorId) ?? b.refund.operatorId) : "", text(b.refund?.note ?? ""), text(b.note ?? ""),
      ]),
    );
    return csv([head, ...rows]);
  }

  if (what === "handover") {
    const s = await festivalStats(listingId, { day }, now);
    // The food-bills column appears only at an event that bills food at a counter.
    const food = s.operators.some((o) => o.foodSales !== undefined);
    const extra = <T,>(v: T) => (food ? [v] : []);
    const head = ["Operator", "Booth", "Cash", "UPI", "Card", "Total to hand over", "Complimentary given", "Of which counter sales", ...extra("Of which food bills"), "Transactions"];
    const rows = s.operators.map((o) => [text(o.operatorName ?? o.operatorId), text(o.boothName ?? ""), o.cash, o.upi, o.card, R(P(o.cash) + P(o.upi) + P(o.card)), o.complimentary, o.counterSales, ...extra(o.foodSales ?? 0), o.count]);
    const sum = (f: (o: OpsHandoverRow) => number) => R(s.operators.reduce((t, o) => t + P(f(o)), 0));
    return csv([head, ...rows, ["Total", "", sum((o) => o.cash), sum((o) => o.upi), sum((o) => o.card), sum((o) => o.cash + o.upi + o.card), sum((o) => o.complimentary), sum((o) => o.counterSales), ...extra(sum((o) => o.foodSales ?? 0)), s.operators.reduce((t, o) => t + o.count, 0)]]);
  }

  const base = await loadBase(listingId);
  // Every row about a guest ends with their member tags with the organiser (read once, matched by phone).
  const [bookings, tags] = await Promise.all([repo.bookings.listForTargets([listingId], []), tagsByPhone(base.listing.hostId)]);
  const bookingById = new Map(bookings.map((b) => [b.id, b]));

  if (what === "sales") {
    const lines = saleLines(base, bookings.filter((b) => ENTITLED.includes(b.status))).filter((l) => !day || l.day === day);
    const [names, accounts] = await Promise.all([operatorNames(base, lines.map((l) => l.booking.createdBy).filter((x): x is string => !!x)), accountPhones(accountsToLook(lines.map((l) => l.booking)))]);
    const head = ["Booking", "Booked at (IST)", "Sold", "Payment", "Status", "Guest", "Phone", "Item", "Type", "Day", "Qty", ...(money ? ["Unit price", "Value after discount"] : []), "Sold by", "Tags"];
    lines.sort((a, b) => a.booking.createdAt.localeCompare(b.booking.createdAt) || a.booking.id.localeCompare(b.booking.id));
    return csv([
      head,
      ...lines.map((l) => [
        l.booking.code,
        istStamp(l.booking.createdAt),
        { counter: "At the counter", online: "Online", import: text(`Imported${l.booking.soldVia ? ` (${l.booking.soldVia})` : ""}`) }[sourceOf(l.booking)],
        l.booking.paymentMethod === "split" && money ? splitWords(l.booking.cashPart, R(valueP(l.booking))) : METHOD[methodOf(l.booking)] ?? methodOf(l.booking),
        l.booking.status,
        text(l.booking.attendee?.name ?? ""),
        l.booking.attendee?.phone ?? "",
        text(l.label),
        l.kind,
        l.sessionId ? base.sessionById.get(l.sessionId)?.label ?? l.day ?? "" : "All days",
        l.qty,
        ...(money ? [l.unitPrice, R(l.paise)] : []),
        text(l.booking.createdBy ? names.get(l.booking.createdBy) ?? "" : ""),
        text(tagsText(tags, bookingPhone(l.booking, accounts))),
      ]),
    ]);
  }

  const vendorOf = (l: LedgerEntry) => base.booths.find((b) => b.id === ((l.type === "refund" && l.refId ? ledger.find((x) => x.id === l.refId)?.boothId : null) ?? l.boothId))?.vendor ?? null;
  const boothNameOf = (id: string | null) => (id ? base.booths.find((b) => b.id === id)?.name ?? "Removed booth" : "");

  if (what === "admissions") {
    // Two ways in: the gate admits a ticket QR (`admit` redemption), or taps a card holding today's entry
    // (`credit_use` on an entry purse, less any refund of that tap). Either is one row; a tap refunded in full is left out.
    const [rows, ents, taps, cards] = await Promise.all([
      repo.festival.redemptions.listByListing(listingId, { kind: "admit" }),
      repo.festival.entitlements.byListing(listingId, { kind: "entry" }),
      repo.festival.ledger.listByListing(listingId, { types: ["credit_use", "refund"] }),
      repo.festival.cards.listByListing(listingId),
    ]);
    const entById = new Map(ents.map((e) => [e.id, e]));
    const cardById = new Map(cards.map((c) => [c.id, c]));
    const dayOfRow = (r: Redemption) => {
      const sid = entById.get(r.entitlementId)?.sessionId;
      return (sid ? base.dayOf.get(sid) : null) ?? r.day;
    };
    const tapDay = (l: LedgerEntry) => {
      const e = base.entryPurse(l.purse);
      return (e ? base.dayOf.get(e.sessionId) : null) ?? l.day;
    };
    const undone = new Map<string, number>();
    for (const l of taps) if (l.type === "refund" && l.refId && base.entryPurse(l.purse)) undone.set(l.refId, (undone.get(l.refId) ?? 0) + l.amount);
    const shownTaps = taps
      .filter((l) => l.type === "credit_use" && base.entryPurse(l.purse) && (!day || tapDay(l) === day))
      .map((l) => ({ l, qty: -l.amount - (undone.get(l.id) ?? 0) }))
      .filter((t) => t.qty > 0);
    const shown = rows.filter((r) => !day || dayOfRow(r) === day).reverse();
    const tapBooking = (l: LedgerEntry) => bookingById.get(l.bookingId ?? cardById.get(l.cardId)?.bookingId ?? "") ?? null;
    const [names, accounts] = await Promise.all([
      operatorNames(base, [...shown.map((r) => r.operatorId), ...shownTaps.map((t) => t.l.operatorId)]),
      accountPhones(accountsToLook([...shown.map((r) => bookingById.get(r.bookingId)), ...shownTaps.map((t) => tapBooking(t.l))].filter((b): b is Booking => !!b), shownTaps.map((t) => cardById.get(t.l.cardId)).filter((c): c is WalletCard => !!c))),
    ]);
    const label = itemLabels(base);
    const out: { at: string; row: (string | number)[] }[] = [
      ...shown.map((r) => {
        const e = entById.get(r.entitlementId);
        const b = bookingById.get(r.bookingId);
        return { at: r.createdAt, row: [istStamp(r.createdAt), dayOfRow(r), r.qty, text(join(e?.label ?? "Entry", e?.sessionId ? base.sessionById.get(e.sessionId)?.label : "")), text(boothNameOf(r.boothId)), text(names.get(r.operatorId) ?? r.operatorId), b?.code ?? "", text(b?.attendee?.name ?? ""), b?.attendee?.phone ?? "", "Ticket QR", "", text(tagsText(tags, bookingPhone(b, accounts)))] };
      }),
      ...shownTaps.map(({ l, qty }) => {
        const card = cardById.get(l.cardId);
        const b = tapBooking(l);
        const e = base.entryPurse(l.purse)!;
        const phone = cardPhone(card, accounts, b);
        return { at: l.createdAt, row: [istStamp(l.createdAt), tapDay(l), qty, text(join(label(e.itemKey), base.sessionById.get(e.sessionId)?.label)), text(boothNameOf(l.boothId)), text(names.get(l.operatorId) ?? l.operatorId), b?.code ?? "", text(card?.holderName ?? b?.attendee?.name ?? ""), phone ?? "", "Tap card", card?.uid ?? "", text(tagsText(tags, phone))] };
      }),
    ];
    out.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return csv([["Time (IST)", "Event day", "People", "Ticket", "Gate", "Admitted by", "Booking", "Guest", "Phone", "Admitted with", "Card", "Tags"], ...out.map((o) => o.row)]);
  }

  const [ledger, cards] = await Promise.all([repo.festival.ledger.listByListing(listingId, day ? { day } : {}), repo.festival.cards.listByListing(listingId)]);
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const ledgerBooking = (l: LedgerEntry) => bookingById.get(l.bookingId ?? cardById.get(l.cardId)?.bookingId ?? "") ?? null;
  const [names, accounts] = await Promise.all([
    operatorNames(base, ledger.map((l) => l.operatorId)),
    accountPhones(accountsToLook(ledger.map(ledgerBooking).filter((b): b is Booking => !!b), [...new Set(ledger.map((l) => l.cardId))].map((id) => cardById.get(id)).filter((c): c is WalletCard => !!c))),
  ]);
  const label = itemLabels(base);
  return csv([
    ["Time (IST)", "Day", "Type", "Card", "Money (₹)", "Credits (units)", "Credit", "Balance after", "Collected (₹)", "Method", "Booth", "Operator", "Booking", "Items", "Note", "Entry id", "Reverses entry", "GST rate (%)", "GST mode", "Taxable (₹)", "GST (₹)", "Vendor", "Vendor GSTIN", "Discount (₹)", "Discount rule", "Tags"],
    ...ledger.reverse().map((l) => {
      const cash = l.purse === CASH_PURSE;
      const p = parsePurse(l.purse);
      return [
        istStamp(l.createdAt),
        l.day,
        l.type,
        cardById.get(l.cardId)?.uid ?? "",
        cash ? l.amount : "",
        cash ? "" : l.amount,
        p.cash ? "" : text(join(label(p.itemKey, p.sessionId), p.sessionId ? base.sessionById.get(p.sessionId)?.label : "")),
        l.balanceAfter,
        l.collected,
        l.method === "split" ? splitWords(l.cashPart, l.collected) : l.method ? METHOD[l.method] ?? l.method : "",
        text(boothNameOf(l.boothId)),
        text(names.get(l.operatorId) ?? l.operatorId),
        (l.bookingId ? bookingById.get(l.bookingId)?.code : null) ?? "",
        text(itemsText(l.items)),
        text(l.note),
        l.id,
        l.refId ?? "",
        // Positive on a charge, negative on its refund, like the money column reversed.
        l.tax ? l.tax.rate : "",
        l.tax ? (l.tax.inclusive ? "included" : "added") : "",
        l.tax ? (l.type === "refund" ? -l.tax.taxable : l.tax.taxable) : "",
        l.tax ? (l.type === "refund" ? -l.tax.gst : l.tax.gst) : "",
        // The stall's vendor as recorded today (not a copy from the time of the charge), on money taken at that stall.
        text(l.type === "charge" || l.type === "refund" ? vendorOf(l)?.businessName ?? "" : ""),
        l.type === "charge" || l.type === "refund" ? vendorOf(l)?.gstin ?? "" : "",
        // Taken off before GST. Positive on a charge, negative on its refund.
        l.discount ? (l.type === "refund" ? -l.discount.amount : l.discount.amount) : "",
        text(l.discount ? l.discount.name : ""),
        // The card holder's member tags (their number, else their account's, else their booking's).
        text(tagsText(tags, cardPhone(cardById.get(l.cardId), accounts, ledgerBooking(l)))),
      ];
    }),
  ]);
}

// ---------------------------------------------------------------------------
// Who may see what
// ---------------------------------------------------------------------------

/**
 * Host console access to one festival's stats: the listing must belong to the active host and be a
 * festival (404 otherwise, as for any listing that isn't yours), and a manager must have it in
 * scope (403). `money` follows the console rule: rupee totals are for the owner only.
 */
export async function hostFestivalAccess(ctx: HostContext, listingId: string): Promise<{ listing: Listing; money: boolean }> {
  assertOperate(ctx);
  const listing = await repo.listings.byId(listingId);
  if (!listing || listing.hostId !== ctx.host.id || !festivalOf(listing)) throw notFound("Event not found");
  if (!inScope(ctx, listingId)) throw forbidden("You don't have access to this event");
  assertCanAny(ctx, ["reports", "event_setup"]);
  return { listing, money: can(ctx, "money") };
}

export async function hostFestivalStats(ctx: HostContext, listingId: string, opts: { day?: string | null } = {}, now: Date = new Date()): Promise<{ stats: FestivalStatsResult; money: boolean }> {
  const { money } = await hostFestivalAccess(ctx, listingId);
  const stats = await festivalStats(listingId, opts, now);
  return { stats: money ? stats : hideMoney(stats), money };
}

export async function hostFestivalAudit(ctx: HostContext, listingId: string, filter: Omit<FestivalAuditFilter, "money"> = {}): Promise<{ rows: FestivalAuditRow[]; money: boolean }> {
  const { money } = await hostFestivalAccess(ctx, listingId);
  return { rows: await festivalAudit(listingId, { ...filter, money }), money };
}

/** The choices for the activity log's booth and operator filters: every booth, and everyone who can work the event. */
export async function hostFestivalAuditOptions(ctx: HostContext, listingId: string): Promise<{ booths: { id: string; name: string }[]; operators: { id: string; name: string }[] }> {
  const { listing } = await hostFestivalAccess(ctx, listingId);
  const [booths, staff, members] = await Promise.all([repo.festival.booths.listByListing(listingId), repo.festival.staff.byListing(listingId), repo.members.listByHost(listing.hostId)]);
  const people = new Map<string, string>();
  for (const s of staff) if (s.userId) people.set(s.userId, s.name ?? s.phone);
  for (const m of members) if (m.userId && !people.has(m.userId) && (m.role === "owner" || m.scope === null || m.scope.includes(listingId))) people.set(m.userId, m.name ?? m.phone);
  return { booths: booths.map((b) => ({ id: b.id, name: b.name })), operators: [...people].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)) };
}

export async function hostFestivalExport(ctx: HostContext, listingId: string, what: FestivalExport, opts: { day?: string | null } = {}, now: Date = new Date()): Promise<string> {
  const { money } = await hostFestivalAccess(ctx, listingId);
  return festivalExportCsv(listingId, what, { ...opts, money }, now);
}

/**
 * Stats in the staff portal: anyone on the event's team with the `stats` permission (403 without).
 * Event staff given `stats` by the organiser see money. Host managers reach the portal with every
 * permission, so the console rule is applied to them here too: only the owner sees rupee totals.
 */
export async function opsFestivalStats(user: User, listingId: string, opts: { day?: string | null } = {}, now: Date = new Date()): Promise<{ stats: FestivalStatsResult; money: boolean }> {
  const ctx = await resolveOpsContext(user, listingId);
  if (!ctx) throw forbidden("You're not on the team for this event");
  assertOps(ctx, "stats");
  const money = !ctx.isManager || (await managerSeesMoney(user, ctx.listing));
  const stats = await festivalStats(listingId, opts, now);
  return { stats: money ? stats : hideMoney(stats), money };
}
