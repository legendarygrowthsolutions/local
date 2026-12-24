import type { BookingItem } from "@/contracts";
import type { Draft } from "@/stores/booking-draft";
import {
  festivalSaleItems,
  NO_HELD_ENTRY,
  passAdmits,
  priceFestivalCart,
  type CartResult,
  type CartSelection,
  type CartSession,
  type CartTicket,
  type FestivalSaleItem,
  type HeldEntry,
} from "@/lib/festival/cart";
import { daysBetween, formatDate, fromISO } from "@/lib/time";

/**
 * Pure helpers for multi-day ("festival") bookings, shared by the ticket picker, the journey's
 * summary, the review / ticket / booking screens and the server's booking view. No React, no
 * database: everything here is derived from the listing's tickets and days and the buyer's draft.
 */

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const dayMonth = (ymd: string) => formatDate(ymd).split(", ")[1]; // "23 Dec"

/**
 * One label for the days a booking covers: "Wed, 23 Dec" for one day, "23–26 Dec" for a run of days,
 * "23, 26 Dec" for a couple of separate ones ("30 Dec – 2 Jan" / "30 Dec, 2 Jan" across months).
 */
export function daysLabel(ymds: string[]): string {
  const days = [...new Set(ymds)].sort();
  if (days.length === 0) return "";
  if (days.length === 1) return formatDate(days[0]);
  const first = days[0];
  const last = days[days.length - 1];
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const run = daysBetween(first, last) === days.length - 1;
  if (run || days.length > 3) return sameMonth ? `${Number(first.slice(8))}–${dayMonth(last)}` : `${dayMonth(first)} – ${dayMonth(last)}`;
  if (sameMonth) return `${days.map((d) => Number(d.slice(8))).join(", ")} ${dayMonth(last).split(" ")[1]}`;
  return days.map(dayMonth).join(", ");
}

// ---------------------------------------------------------------------------
// Booking lines grouped by day
// ---------------------------------------------------------------------------

export type DaySession = Pick<CartSession, "id" | "label" | "startsAt" | "endsAt">;

export interface FestivalLine {
  /** The ticket's own name, without the day ("Movie Night"). */
  name: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface FestivalDayGroup {
  /** The day; null for lines that cover the whole event (a season pass). */
  sessionId: string | null;
  /** "Day 1", or "All days" for the pass group. */
  label: string;
  /** IST date of the day; null for the pass group. */
  ymd: string | null;
  startsAt: string | null;
  endsAt: string | null;
  lines: FestivalLine[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A booking's ticket lines grouped by day, days in date order, whole-event lines (passes) last.
 * `sessions` gives the day names; a line whose day isn't in it falls back to its own date.
 */
export function groupByDay(items: Pick<BookingItem, "sessionId" | "label" | "qty" | "unitPrice" | "startsAt" | "endsAt" | "ticketTypeId">[], sessions: DaySession[]): FestivalDayGroup[] {
  const groups = new Map<string, FestivalDayGroup>();
  for (const it of items) {
    const s = it.sessionId ? sessions.find((x) => x.id === it.sessionId) ?? null : null;
    const key = it.sessionId ?? "";
    let g = groups.get(key);
    if (!g) {
      const startsAt = it.sessionId ? s?.startsAt ?? it.startsAt : null;
      g = {
        sessionId: it.sessionId,
        label: it.sessionId ? s?.label ?? (startsAt ? formatDate(fromISO(startsAt).ymd) : "Day") : "All days",
        ymd: startsAt ? fromISO(startsAt).ymd : null,
        startsAt,
        endsAt: it.sessionId ? s?.endsAt ?? it.endsAt : null,
        lines: [],
      };
      groups.set(key, g);
    }
    const suffix = s ? ` · ${s.label}` : "";
    const name = suffix && it.label.endsWith(suffix) ? it.label.slice(0, -suffix.length) : it.label;
    g.lines.push({ name, qty: it.qty, unitPrice: it.unitPrice, amount: r2(it.qty * it.unitPrice) });
  }
  return [...groups.values()].sort((a, b) => (a.startsAt ?? "~").localeCompare(b.startsAt ?? "~"));
}

/** "Day 1 · Wed, 23 Dec" (or just the label for the pass group). */
export const dayTitle = (g: Pick<FestivalDayGroup, "label" | "ymd">) => (g.ymd ? `${g.label} · ${formatDate(g.ymd)}` : g.label);

/** "2 × Entry, 1 × Movie Night" */
export const linesText = (lines: FestivalLine[]) => lines.map((l) => `${l.qty > 1 ? `${l.qty} × ` : ""}${l.name}`).join(", ");

// ---------------------------------------------------------------------------
// The buyer's picks → the order the server prices
// ---------------------------------------------------------------------------

export interface FestivalDayPick {
  session: CartSession;
  /** The day's admission ticket on sale online (the first one, in ticket order); null when it has none. */
  entry: FestivalSaleItem | null;
  /** Add-ons of the day, in ticket order, including ones only sold at the venue (shown, not buyable). */
  addons: FestivalSaleItem[];
  selected: boolean;
  /** The buyer already holds entry for this day (a day ticket or a pass from an earlier booking). */
  held: boolean;
  /** Can be picked: the day is still on and either has entry on sale or the buyer is covered. */
  selectable: boolean;
  /** Why not, in the buyer's words. */
  reason: string | null;
  /** Paid day-entry tickets this order includes for the day. */
  entryQty: number;
  /** People admitted on this day by a pass in this order. */
  passCovered: number;
}

export interface FestivalPick {
  /** The most people admitted on any one day of this order (passes plus that day's entry tickets); at least 1. */
  people: number;
  /** Passes (that admit) in the order. */
  passQty: number;
  /** The pass tier(s) on sale online right now, usually one. */
  passes: FestivalSaleItem[];
  days: FestivalDayPick[];
  /** The buyer already holds a pass: entry is covered on every day. */
  heldPass: boolean;
  /** What to send to the server: one line per ticket type with a quantity. */
  selection: CartSelection[];
}

const REASONS: Record<NonNullable<FestivalSaleItem["reason"]>, string> = {
  wrong_channel: "At the venue only",
  session_unavailable: "Ended",
  sold_out: "Sold out",
  pass_tier_unavailable: "Not on sale",
};
export const saleReason = (i: FestivalSaleItem) => (i.reason ? REASONS[i.reason] : null);

/**
 * Turn the draft (ticket quantities, and days opened for extras) into the order. Everything is a quantity the buyer
 * picks; there is no head count.
 *
 * - Passes: `draft.tickets[passId]`, only for a tier that is on sale now.
 * - Day entry: `draft.tickets[entryId]`, as many as they pick (pass holders don't need one).
 * - Add-ons: `draft.tickets[addonId]`. Ones sold only at the venue are never ordered online.
 * - A day is in the order when anything of it has a quantity, or it is in `draft.days` (opened to add extras
 *   to a pass or to entry the buyer already holds).
 */
export function festivalPick(tickets: CartTicket[], sessions: CartSession[], draft: Pick<Draft, "tickets" | "people" | "days">, held: HeldEntry = NO_HELD_ENTRY, now: Date = new Date()): FestivalPick {
  const items = festivalSaleItems(tickets, sessions, { channel: "online", now });
  const qtyOf = (id: string) => Math.max(0, Math.floor(draft.tickets[id] ?? 0));
  const passes = items.filter((i) => i.ticket.kind === "pass" && i.available);
  const passQty = passes.filter((i) => passAdmits(i.ticket)).reduce((s, i) => s + qtyOf(i.ticket.id), 0);
  const picked = new Set(draft.days ?? []);
  const selection: CartSelection[] = [];
  const add = (ticketTypeId: string, qty: number) => void (qty > 0 && selection.push({ ticketTypeId, qty }));

  const days: FestivalDayPick[] = [...sessions]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((session) => {
      const ofDay = items.filter((i) => i.ticket.sessionId === session.id);
      const entries = ofDay.filter((i) => i.ticket.kind === "entry" && i.reason !== "wrong_channel");
      const entry = entries.find((i) => i.available) ?? entries[0] ?? null;
      const addons = ofDay.filter((i) => i.ticket.kind === "addon");
      const isHeld = held.pass || held.entryDays.includes(session.id);
      const over = new Date(session.endsAt).getTime() <= now.getTime();
      // Someone is admitted that day without buying its entry: the buyer already is, or a pass in this order.
      const covered = isHeld || passQty > 0;
      let reason: string | null = null;
      if (over) reason = "Ended";
      else if (!covered && !entry) reason = "At the venue only";
      else if (!covered && !entry!.available) reason = saleReason(entry!);
      const selectable = reason === null;
      const wanted = picked.has(session.id) || ofDay.some((i) => i.reason !== "wrong_channel" && qtyOf(i.ticket.id) > 0);
      const selected = selectable && wanted;
      const entryQty = !selected || !entry?.available ? 0 : qtyOf(entry.ticket.id);
      return { session, entry, addons, selected, held: isHeld, selectable, reason, entryQty, passCovered: selected ? passQty : 0 };
    });

  // Ticket order (entry, add-ons, passes as the host arranged them) so the lines read the same everywhere.
  for (const i of items) {
    const t = i.ticket;
    if (t.kind === "pass") {
      if (passes.includes(i)) add(t.id, qtyOf(t.id));
      continue;
    }
    const day = days.find((d) => d.session.id === t.sessionId);
    if (!day?.selected) continue;
    if (t.kind === "entry") {
      if (day.entry === i) add(t.id, day.entryQty);
    } else if (i.reason !== "wrong_channel") add(t.id, qtyOf(t.id));
  }
  const people = Math.max(1, ...days.map((d) => d.passCovered + d.entryQty));
  return { people, passQty, passes, days, heldPass: held.pass, selection };
}

/**
 * Add-ons need entry for their day. Gives every day that has add-ons picked but no way in (no entry picked, no pass,
 * none held) one entry, when it is on sale. `added` = the session ids that got one.
 */
export function withAddonEntry(tickets: Record<string, number>, days: FestivalDayPick[], covered: boolean): { tickets: Record<string, number>; added: string[] } {
  const next = { ...tickets };
  const added: string[] = [];
  if (covered) return { tickets: next, added };
  for (const { entry, held, addons, session } of days) {
    if (held || !entry?.available || (next[entry.ticket.id] ?? 0) > 0) continue;
    if (!addons.some((a) => a.reason !== "wrong_channel" && (next[a.ticket.id] ?? 0) > 0)) continue;
    next[entry.ticket.id] = 1;
    added.push(session.id);
  }
  return { tickets: next, added };
}

/** Price the picks with the same function (and the same per-type cap) the server uses. */
export function festivalCart(tickets: CartTicket[], sessions: CartSession[], pick: FestivalPick, opts: { now: Date; maxPerType: number; held?: HeldEntry }): CartResult {
  return priceFestivalCart(tickets, sessions, pick.selection, { channel: "online", now: opts.now, maxPerType: opts.maxPerType, held: opts.held ?? NO_HELD_ENTRY });
}

/** The cart's priced lines grouped by day, for the summary ("Day 1: Entry × 2 ₹200, Movie Night × 1 ₹250"). */
export function cartByDay(cart: CartResult, sessions: DaySession[]): FestivalDayGroup[] {
  return groupByDay(
    cart.lines.map((l) => ({ ticketTypeId: l.ticketTypeId, sessionId: l.sessionId, label: l.label, qty: l.qty, unitPrice: l.unitPrice, startsAt: l.startsAt, endsAt: l.endsAt })),
    sessions,
  );
}

/** "3 tickets · 2 days", "1 pass", "2 passes · extras on 1 day". */
export function pickSummary(pick: FestivalPick): string {
  if (pick.selection.length === 0) return "Pick tickets";
  const days = pick.days.filter((d) => d.selected && (d.entryQty > 0 || d.passCovered > 0 || d.held)).length;
  const entries = pick.days.reduce((s, d) => s + d.entryQty, 0);
  const parts = [
    ...(pick.passQty ? [`${pick.passQty} ${pick.passQty === 1 ? "pass" : "passes"}`] : []),
    ...(entries ? [`${entries} ${entries === 1 ? "ticket" : "tickets"}`] : []),
    ...(days && !pick.passQty ? [`${days} ${days === 1 ? "day" : "days"}`] : []),
  ];
  return parts.join(" · ") || "Extras";
}
