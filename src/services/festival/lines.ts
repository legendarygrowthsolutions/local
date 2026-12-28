import "server-only";
import type { Booking, BookingItem, JourneyTemplate, Listing } from "@/contracts";
import { repo } from "@/repositories";
import { NO_HELD_ENTRY, passAdmits, priceFestivalCart, type CartChannel, type HeldEntry } from "@/lib/festival/cart";
import type { TicketLines } from "../booking-items";
import { badRequest, ServiceError } from "../errors";
import { loadInventory } from "../inventory";
import { dayEndsOf, isFestival, isSharedWalkIn } from "./config";

/** Bookings that count as "the guest has this": paid / free-confirmed, including already admitted. */
export const ENTITLED: Booking["status"][] = ["confirmed", "checked_in"];

/**
 * Entry the account already holds for this event from confirmed / checked-in bookings: a pass, and
 * the days it has day entry for, with how many of each and the add-ons already bought. Nothing for the shared walk-in account (see `isSharedWalkIn`).
 */
export async function heldEntry(listingId: string, userId: string): Promise<HeldEntry> {
  const user = await repo.users.byId(userId);
  if (!user || isSharedWalkIn(user)) return NO_HELD_ENTRY;
  const mine = (await repo.bookings.listByUser(userId)).filter((b) => b.listingId === listingId && ENTITLED.includes(b.status));
  if (!mine.length) return NO_HELD_ENTRY;
  const tickets = await repo.listings.ticketTypes([listingId]);
  const counts = { passes: 0, entries: {} as Record<string, number>, addons: {} as Record<string, number> };
  const held: HeldEntry = { pass: false, entryDays: [], counts };
  for (const b of mine)
    for (const it of b.items) {
      const t = tickets.find((x) => x.id === it.ticketTypeId);
      if (!t) continue;
      if (passAdmits(t)) {
        held.pass = true;
        counts.passes += it.qty;
      }
      if (t.kind === "addon") counts.addons[t.id] = (counts.addons[t.id] ?? 0) + it.qty;
      const day = it.sessionId ?? t.sessionId;
      if (t.kind === "entry" && day) {
        if (!held.entryDays.includes(day)) held.entryDays.push(day);
        counts.entries[day] = (counts.entries[day] ?? 0) + it.qty;
      }
    }
  return held;
}

/**
 * The festival counterpart of `buildTicketLines`: validate a multi-day order (entry, add-ons,
 * passes) against stock and the festival rules and price it. Same `TicketLines` shape, so the hold,
 * host-booking and counter-sale paths can use either. Differences from a plain ticket order:
 *
 * - There is no single date: each item carries its OWN `sessionId` / `startsAt` / `endsAt` from its
 *   ticket's day; a pass line has `sessionId: null` and spans the first session's start to the
 *   last one's end. The booking's `startsAt` is the earliest line start, `endsAt` the latest line
 *   end, and `session` is always null.
 * - `channel` picks the price (`price` online, `counterPrice ?? price` at the counter) and which
 *   tickets may be sold (`ticket.channel`).
 * - `tpl.rules.maxPerOrder` caps each ticket type, not the order's total across days.
 * - An add-on needs that day's entry: in this order, or already held by `opts.userId`
 *   (confirmed / checked-in bookings for this listing). Without `userId` only the order counts.
 *
 * The rules live in `priceFestivalCart` (lib/festival/cart), which the screens also use. Throws the
 * first problem as a ServiceError: 400 for a wrong request, 409 with the issue's code (`sold_out`,
 * `session_unavailable`, `pass_tier_unavailable`) when it lost to stock or time. Call it inside the
 * same transaction that inserts the booking, like `buildTicketLines`.
 */
export async function buildFestivalLines(
  listing: Listing,
  tpl: JourneyTemplate,
  req: { tickets: { ticketTypeId: string; qty: number }[] },
  now: Date,
  opts: { channel: CartChannel; userId?: string | null; ignoreOrderLimits?: boolean; /** The buyer is already inside the venue (a sale at an event stall): an add-on doesn't need their own entry on record. */ assumeEntry?: boolean; /** A buyer's own order: one entry (or pass) for each of an add-on. */ entryPerAddon?: boolean },
): Promise<TicketLines> {
  if (!isFestival(listing)) throw badRequest("This listing isn't set up as a multi-day event");
  if (tpl.bookingMode === "none") throw badRequest("This listing doesn't take bookings");
  for (const l of req.tickets) if (!Number.isInteger(l.qty) || l.qty < 1) throw badRequest("Pick at least one of each ticket");
  const inv = (await loadInventory([listing], now)).get(listing.id)!;
  const wantsAddon = req.tickets.some((l) => inv.tickets.find((t) => t.id === l.ticketTypeId)?.kind === "addon");
  const held = opts.assumeEntry ? { pass: true, entryDays: [] } : opts.userId && wantsAddon ? await heldEntry(listing.id, opts.userId) : NO_HELD_ENTRY;

  const cart = priceFestivalCart(inv.tickets, inv.sessions, req.tickets, {
    channel: opts.channel,
    now,
    dayEndsMins: dayEndsOf(listing),
    maxPerType: tpl.rules.maxPerOrder,
    ignoreOrderLimits: opts.ignoreOrderLimits,
    held,
    entryPerAddon: opts.entryPerAddon,
  });
  const problem = cart.issues[0];
  if (problem) throw new ServiceError(problem.status, problem.status === 409 ? problem.code : "bad_request", problem.message, { ticketTypeId: problem.ticketTypeId, issues: cart.issues });

  // GST set on the ticket in the listing editor: inside the price, or charged on top at checkout.
  const gst = (id: string) => {
    const t = inv.tickets.find((x) => x.id === id);
    const pct = t?.gstPct ?? 0;
    return pct > 0 ? { gstPct: pct, ...(t?.gstInclusive ? { gstInclusive: true } : {}) } : {};
  };
  const items: BookingItem[] = cart.lines.map((l) => ({
    ticketTypeId: l.ticketTypeId,
    sessionId: l.sessionId,
    resourceId: null,
    startsAt: l.startsAt,
    endsAt: l.endsAt,
    label: l.label,
    qty: l.qty,
    unitPrice: l.unitPrice,
    ...gst(l.ticketTypeId),
  }));
  return { items, subtotal: cart.total, startsAt: cart.startsAt!, endsAt: cart.endsAt!, session: null };
}
