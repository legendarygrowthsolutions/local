import "server-only";
import type { z } from "zod";
import { entryByQr, type Booking, type OpsAdmitSchema, type OpsBookingView, type OpsEntitlementView, type OpsScanResult, type OpsScanSchema } from "@/contracts";
import { repo } from "@/repositories";
import { newId } from "@/lib/crypto";
import { LOOKUP_HINT } from "@/lib/ops/lookup";
import { badRequest, notFound } from "../errors";
import { readLookup } from "../lookup";
import { sessionDay, todaySession } from "./config";
import { guestsByPhone, guestView } from "./guest";
import { ENTITLED } from "./lines";
import { assertOps, opsBooth, withOpsRequest, type OpsContext } from "./ops-context";
import { assertAnyOps, LOOKUP_PERMISSIONS, opsError } from "./state";
import { freshEntryMode } from "./wallet";

/**
 * The gate: read a booking QR, say whether its holder can come in today, and admit them.
 * A scan never admits anyone; `admit` does, for a chosen number of people, exactly once per request.
 * When the event keeps entry on the tap card only (`entryMode: "card"`), the QR admits no one: `admit` is refused
 * (`wrong_booth`) and the scan tells staff to send the guest to the box office; the gate taps cards (`useCredit`).
 * With `both`, the QR admits whatever of the booking hasn't been put on a card.
 */

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/**
 * The verdict for a guest at the gate right now. It predicts `admit`: `ok` only when an entry for
 * today has places left AND its booking is fully paid. Today's entry on the returned view is the
 * one to admit against (a paid one with places left when there is one).
 */
async function verdictFor(ctx: OpsContext, scanned: Booking, view: OpsBookingView, now: Date): Promise<OpsScanResult> {
  const invalid = (message: string): OpsScanResult => ({ verdict: "invalid", message, booking: view });
  if (scanned.status === "cancelled" || scanned.status === "refunded") return invalid("This booking was cancelled");
  if (scanned.status === "no_show") return invalid("This booking was marked as a no-show");
  if (!ENTITLED.includes(scanned.status)) return invalid("This booking isn't paid for yet");

  const today = todaySession(await repo.listings.sessions([ctx.listing.id]), now, ctx.festival.dayEndsMins);
  const todays = today ? view.entries.filter((e) => e.sessionId === today.id) : [];
  if (!today || !todays.length) {
    const days = [...new Set(view.entries.map((e) => e.dayLabel).filter(Boolean))];
    const holds = days.length ? ` This guest has entry for ${days.join(", ")}.` : view.entries.length ? "" : " This guest has no entry ticket.";
    return { verdict: "no_entry_today", message: `${today ? `No entry for today (${today.label}).` : "The event isn't on today."}${holds}`, booking: { ...view, entryToday: null } };
  }
  const open = todays.filter((e) => e.remaining > 0);
  if (!open.length) {
    const total = todays.reduce((s, e) => s + e.qty, 0);
    return { verdict: "used", message: `Already in: ${total === 1 ? "this ticket was used today" : `all ${total} on this booking were admitted today`}`, booking: { ...view, entryToday: todays[0] } };
  }
  // Entry is on payment: an unpaid booking's entry can't be used until the desk collects.
  const due = new Map<string, number>();
  for (const id of new Set(open.map((e) => e.bookingId))) due.set(id, id === scanned.id ? scanned.amountDue ?? 0 : (await repo.bookings.byId(id))?.amountDue ?? 0);
  const paid = open.filter((e) => (due.get(e.bookingId) ?? 0) <= 0);
  if (!paid.length) {
    const first: OpsEntitlementView = open[0];
    return { verdict: "invalid", message: `Not paid: collect ₹${due.get(first.bookingId)} at the desk before letting them in`, booking: { ...view, entryToday: first } };
  }
  const places = paid.reduce((s, e) => s + e.remaining, 0);
  return { verdict: "ok", message: `${today.label}: ${people(places)} can enter`, booking: { ...view, entryToday: paid[0] } };
}

/** What staff are told when the ticket QR can't admit because entry here is a credit on the tap card. */
const ON_CARD = "Entry at this event is on the tap card: send the guest to the Box Office to collect it on a card, then tap the card at the gate.";

async function scanBooking(ctx: OpsContext, booking: Booking, now: Date): Promise<OpsScanResult> {
  const view = await guestView(ctx, { bookingId: booking.id }, now);
  if (!view) return { verdict: "invalid", message: "This ticket isn't for this event", booking: null };
  const result = await verdictFor(ctx, booking, view, now);
  // Entry on the card only: the QR never admits. What the guest holds for today is still shown, to collect at the box office.
  if (entryByQr(await freshEntryMode(ctx))) return result;
  if (result.verdict === "ok") {
    const n = result.booking!.entries.filter((e) => e.sessionId === result.booking!.entryToday?.sessionId).reduce((s, e) => s + e.remaining, 0);
    return { ...result, verdict: "no_entry_today", message: `${n} ${n === 1 ? "entry" : "entries"} for today to collect on a tap card at the Box Office. ${ON_CARD}` };
  }
  if (result.verdict === "used") return { ...result, message: `Today's entry on this booking is already on a card or used. Tap the guest's card at the gate.` };
  return result;
}

/**
 * Read what the gate scanned or typed: a booking ID in any form, or the guest's mobile number (lib/ops/lookup.ts).
 * Admits no one and uses nothing up. A number that several guests booked with is not guessed at: the answer lists
 * them (`choices`) and the gate scans the chosen one's booking ID.
 */
export async function scanCode(ctx: OpsContext, input: z.infer<typeof OpsScanSchema>, now = new Date()): Promise<OpsScanResult> {
  assertOps(ctx, "scan", input.boothId);
  if (input.boothId) await opsBooth(ctx, input.boothId, "scan");
  const q = await readLookup(input.code);
  if (!q) throw badRequest(LOOKUP_HINT);
  if (q.by === "phone") {
    const { guests } = await guestsByPhone(ctx, q.value, now);
    if (!guests.length) return { verdict: "invalid", message: `No booking for ${q.value} at this event`, booking: null };
    if (guests.length > 1) return { verdict: "invalid", message: `${guests.length} guests booked with ${q.value}: pick one`, booking: null, choices: guests };
    const booking = await repo.bookings.byId(guests[0].id);
    if (booking) return scanBooking(ctx, booking, now);
  }
  const booking = q.by === "code" ? await repo.bookings.byCode(q.value) : null;
  if (!booking || booking.listingId !== ctx.listing.id) return { verdict: "invalid", message: "No booking with that ID for this event", booking: null };
  return scanBooking(ctx, booking, now);
}

/**
 * Let `qty` people in on an entry entitlement that is valid today. Refused when the entitlement's
 * booking still has money to collect (`payment_due`, no exceptions) or fewer places are left.
 * Returns the refreshed scan result for that booking.
 */
export async function admit(ctx: OpsContext, input: z.infer<typeof OpsAdmitSchema>, now = new Date()): Promise<OpsScanResult> {
  assertOps(ctx, "scan", input.boothId);
  const listingId = ctx.listing.id;
  return withOpsRequest(ctx, input.idempotencyKey, "admit", async () => {
    const booth = input.boothId ? await opsBooth(ctx, input.boothId, "scan") : null;
    // Read inside the request, so a retry of an admit made before the event switched to card entry still gets its stored answer.
    if (!entryByQr(await freshEntryMode(ctx))) throw opsError("wrong_booth", ON_CARD);
    const e = await repo.festival.entitlements.byId(input.entitlementId);
    if (!e || e.listingId !== listingId) throw notFound("That ticket wasn't found for this event");
    const today = todaySession(await repo.listings.sessions([listingId]), now, ctx.festival.dayEndsMins);
    if (e.kind !== "entry" || !today || e.sessionId !== today.id) throw opsError("not_valid_today", e.kind !== "entry" ? "That isn't an entry ticket" : today ? `That entry isn't for today (${today.label})` : "The event isn't on today");
    const booking = await repo.bookings.byId(e.bookingId);
    if (!booking || booking.listingId !== listingId || !ENTITLED.includes(booking.status)) throw opsError("booking_invalid", "That booking isn't confirmed");
    const amountDue = booking.amountDue ?? 0;
    if (amountDue > 0) throw opsError("payment_due", `₹${amountDue} is still to be paid on this booking. Collect it at the desk first.`, { amountDue, bookingId: booking.id });
    if (!(await repo.festival.entitlements.consume(e.id, input.qty))) {
      const remaining = Math.max(0, e.qty - e.used);
      throw opsError("not_enough_left", remaining ? `Only ${people(remaining)} left to admit on this ticket` : "Everyone on this ticket is already in", { remaining, entitlementId: e.id });
    }
    await repo.festival.redemptions.insert({ id: newId("rd"), entitlementId: e.id, bookingId: e.bookingId, listingId, kind: "admit", qty: input.qty, boothId: booth?.id ?? null, operatorId: ctx.user.id, cardId: null, day: sessionDay(today), requestId: input.idempotencyKey, createdAt: now.toISOString() });
    return scanBooking(ctx, booking, now);
  });
}

/** A guest by booking id (from a scan result or a card), for the desk and lookup screens. */
export async function guestLookup(ctx: OpsContext, bookingId: string, now = new Date()): Promise<OpsBookingView> {
  assertAnyOps(ctx, LOOKUP_PERMISSIONS);
  const view = await guestView(ctx, { bookingId }, now);
  if (!view) throw notFound("Booking not found for this event");
  return view;
}
