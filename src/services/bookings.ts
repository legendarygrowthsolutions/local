import "server-only";
import { bookingSeller } from "./seller";
import { comingSoon, eventOnSale } from "@/lib/site-mode";
import { isFromElsewhere, sourcePolicy } from "@/lib/source-terms";
import { isPayAtVenue, NO_SHOW_LIMIT, termsToAccept, type Booking, type Entitlement, type HoldRequest, type Listing, type PayRequest, type RescheduleRequest, type Session, type TicketType } from "@/contracts";
import { repo } from "@/repositories";
import { computePrice, couponAmount, formatINR, gstInside } from "@/lib/pricing";
import { bookableDates } from "@/lib/slots/engine";
import { dateStripParts, formatDay, fromISO } from "@/lib/time";
import { buildCourtLine, buildTicketLines, courtItem, courtSlots } from "./booking-items";
import { loadInventory } from "./inventory";
import { toneFor } from "./cards";
import { acceptsPayAtVenue, effectiveReschedule } from "./host-settings";
import { queueNotification } from "./notifications";
import { newId } from "@/lib/crypto";
import { randomCode } from "@/lib/crypto";
import { config } from "@/lib/config";
import { badRequest, conflict, notFound, ServiceError } from "./errors";
import { rateLimit } from "./rate-limit";
import { assertCouponUsable } from "./coupons";
import { assertDiscountStillValid, bookingHostId, ticketDiscount } from "./discounts";
import { isBookableByLink, isPublic } from "./visibility";
import { isUnlocked, passwordRequired } from "./private-access";
import { cancelWithRefund, confirmCheckout } from "./payments";
import { buildFestivalLines, ensureEntitlements, isFestival, revokeEntitlements } from "./festival";
import { daysLabel, groupByDay, type FestivalDayGroup } from "@/features/booking/festival-format";

const ACTIVE_HOLD: Booking["status"][] = ["held", "pending_payment"];
/** Unpaid holds lock inventory, so cap how many one account can keep at once. */
const MAX_LIVE_HOLDS = 4;

/** Multi-day events sell fixed days: nothing about them can be moved to "another date". */
export const FESTIVAL_FIXED_DAYS = "Tickets for this event are for fixed days";
export const FESTIVAL_USED = "Part of this booking has already been used, so it can't be cancelled";

/**
 * A booking has just been confirmed: give a festival booking its entitlements now, so the gate sees
 * them on the first scan. Never throws: the rows are also created lazily by every reader, so a
 * failure here must not fail the payment that was just taken. Does nothing for other bookings.
 */
export async function grantEntitlements(bookingId: string) {
  try {
    await ensureEntitlements(bookingId);
  } catch (e) {
    console.error("ensureEntitlements failed", bookingId, e);
  }
}

/** Whether any part of a festival booking has been admitted, used or moved onto a tap card. */
export async function festivalBookingUsed(bookingId: string) {
  return (await repo.festival.entitlements.byBooking(bookingId)).some((e) => e.used > 0);
}

async function festivalListingOf(b: Pick<Booking, "listingId">) {
  if (!b.listingId) return null;
  const l = await repo.listings.byId(b.listingId);
  return l && isFestival(l) ? l : null;
}

/**
 * Hold seats or a court slot. Availability is re-checked and the hold inserted in one transaction,
 * so two people can't both get the last seat.
 */
/** `unlock` is the guest's proof for a password-protected private event (lib/private-unlock.ts readUnlock). */
export async function holdBooking(userId: string, req: HoldRequest, now = new Date(), unlock: string | null = null): Promise<Booking> {
  await rateLimit(`hold:${userId}`, 30, 10 * 60_000, "You're doing that a lot. Please wait a few minutes.", now);
  // Before launch only the events listed in SITE_OPEN_EVENTS are on sale (lib/site-mode.ts).
  if (comingSoon()) {
    const l = req.kind === "venue" ? null : await repo.listings.byId(req.targetId);
    if (!l || !eventOnSale(l.slug)) throw new ServiceError(403, "not_on_sale", "Tickets for this aren't on sale yet.");
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const b = await repo.transaction(() => holdOnce(userId, req, now, unlock));
      // Free places are confirmed on the spot; paid ones are confirmed by the payment.
      if (b.status === "confirmed") await grantEntitlements(b.id);
      if (b.status === "confirmed" || b.status === "requested") queueNotification(b.id, "confirmed", { actor: "guest" });
      return b;
    } catch (e) {
      // A booking-code collision (unique index) is astronomically rare; just retry with a new code.
      if (attempt < 2 && /unique|duplicate/i.test(String((e as Error).message)) && /code/i.test(String((e as Error).message))) continue;
      throw e;
    }
  }
}

async function holdOnce(userId: string, req: HoldRequest, now: Date, unlock: string | null): Promise<Booking> {
  // A new hold for the same listing/venue replaces any earlier unpaid one (e.g. Back from review).
  await repo.bookings.releaseHolds(userId, req.targetId);
  if ((await repo.bookings.countLiveHolds(userId)) >= MAX_LIVE_HOLDS)
    throw conflict("You have several unpaid bookings in progress. Finish or let them expire first.", "too_many_holds");
  const code = "LCL" + randomCode(6);
  const base = { id: "bk_" + code, code, userId, couponCode: null as string | null, createdAt: now.toISOString(), paymentRef: null };
  const coupon = req.couponCode ? await repo.coupons.byCode(req.couponCode) : null;
  if (req.couponCode && !coupon) throw badRequest("That coupon code isn't valid", "coupon_invalid");

  if (req.kind === "venue") {
    if (!req.slots) throw badRequest("Pick a slot first");
    const venue = await repo.venues.byId(req.targetId);
    if (!venue || !(await isPublic(venue))) throw notFound("Venue not found");
    const tpl = (await repo.templates.byId(venue.templateId))!;
    const rule0 = (await repo.venues.slotRules((await repo.venues.resources([venue.id])).map((r) => r.id)))[0];
    if (!rule0 || !bookableDates(rule0, now).includes(req.slots.date)) throw badRequest("That date can't be booked yet");
    const line = await buildCourtLine(venue, req.slots, now);
    if (coupon) await assertCouponUsable(userId, coupon, line.subtotal, { now, cityId: venue.cityId });
    const price = computePrice(line.subtotal, tpl.fees, coupon, await ticketDiscount(userId, { hostId: venue.hostId, targetId: venue.id, subtotal: line.subtotal }));
    return repo.bookings.insert({
      ...base,
      kind: "venue",
      listingId: null,
      venueId: venue.id,
      cityId: venue.cityId,
      title: line.title,
      venueName: venue.name,
      status: "held",
      items: [line.item],
      price,
      couponCode: price.discountRule ? null : coupon?.code ?? null,
      attendee: req.attendee ?? null,
      startsAt: line.startsAt,
      endsAt: line.endsAt,
      holdExpiresAt: new Date(now.getTime() + tpl.rules.seatHoldMins * 60_000).toISOString(),
    });
  }

  const listing = await repo.listings.byId(req.targetId);
  if (!listing) throw notFound("Listing not found");
  if (listing.visibility === "private") {
    const host = await repo.hosts.byId(listing.hostId);
    if (!host || !isBookableByLink(listing, host, req.shareToken)) throw notFound("Listing not found");
    if (!(await isUnlocked(listing, unlock))) throw passwordRequired();
  } else if (!(await isPublic(listing))) throw notFound("Listing not found");
  const tpl = (await repo.templates.byId(listing.templateId))!;
  // A multi-day event prices per-day entry, add-ons and passes together; there is no single date (`req.sessionId` is ignored).
  const festival = isFestival(listing);
  const { items, subtotal, session, startsAt, endsAt } = festival
    ? await buildFestivalLines(listing, tpl, { tickets: req.tickets ?? [] }, now, { channel: "online", userId, entryPerAddon: true })
    : await buildTicketLines(listing, tpl, req, now);

  const required = tpl.bookingMode === "rsvp" || tpl.bookingMode === "registration";
  if (required && !req.attendee?.name) throw badRequest("Add your details to continue");
  for (const f of listing.formFields.filter((f) => f.required)) {
    if (!req.attendee?.answers?.[f.id]) throw badRequest(`${f.label} is required`);
  }
  // Every online booking starts as a hold (free places are confirmed right here), so this one check
  // covers paying online, paying at the venue and free confirmations alike.
  const mustAccept = !!termsToAccept(listing);
  if (mustAccept && !req.acceptTerms) throw badRequest("Please agree to the event's terms & conditions to continue", "terms_required");

  if (coupon) await assertCouponUsable(userId, coupon, subtotal, { now, cityId: listing.cityId });
  // A rule discount for this buyer (member tag, first booking, or everyone) is applied without a code.
  const price = computePrice(subtotal, tpl.fees, coupon, await ticketDiscount(userId, { hostId: listing.hostId, targetId: listing.id, subtotal }), items);
  const free = price.total === 0;
  // Free places are confirmed straight away, so one booking per person per date. A festival order
  // has no single date (and people come back for add-ons), so the check doesn't apply to it.
  if (free && !festival) {
    const mine = await repo.bookings.listByUser(userId);
    const dup = mine.some(
      (b) => b.listingId === listing.id && ["requested", "confirmed", "checked_in"].includes(b.status) && b.items.some((i) => i.sessionId === (session?.id ?? null)),
    );
    if (dup) throw conflict("You already have a place for this date. Find it under My bookings.", "already_booked");
  }
  return repo.bookings.insert({
    ...base,
    kind: "listing",
    listingId: listing.id,
    venueId: null,
    cityId: listing.cityId,
    title: listing.title,
    venueName: listing.venueName ?? "",
    status: free ? (tpl.rules.hostApprovalPerBooking ? "requested" : "confirmed") : "held",
    items,
    price,
    couponCode: price.discountRule ? null : coupon?.code ?? null,
    attendee: req.attendee ?? null,
    startsAt,
    endsAt,
    holdExpiresAt: free ? null : new Date(now.getTime() + Math.max(1, tpl.rules.seatHoldMins) * 60_000).toISOString(),
    ...(mustAccept ? { termsAcceptedAt: now.toISOString() } : {}),
  });
}

async function ownBooking(userId: string, id: string) {
  const b = await repo.bookings.byId(id);
  if (!b || b.userId !== userId) throw notFound("Booking not found");
  return b;
}

/**
 * Dummy gateway. A failed attempt keeps the hold (status pending_payment) so the user can retry
 * until the timer runs out; success confirms the booking.
 */
export async function payBooking(userId: string, id: string, req: PayRequest, now = new Date()) {
  await rateLimit(`pay:${userId}`, 20, 10 * 60_000, "Too many payment attempts. Please wait a few minutes.", now);
  if ("razorpayPaymentId" in req) return confirmCheckout(userId, id, req, now);
  if (config.paymentProvider() !== "test") throw new ServiceError(503, "payments_unavailable", "Payments aren't available right now. Please try again later.");
  const r = await repo.transaction(async () => {
    const b = await ownBooking(userId, id);
    if (b.status === "expired") throw new ServiceError(410, "hold_expired", "Your hold expired. Please pick your tickets again.");
    if (!ACTIVE_HOLD.includes(b.status)) throw conflict("This booking can't be paid for");
    // Re-check one-per-account coupons: parallel holds could each have applied the same code.
    if (b.couponCode && req.outcome === "success") {
      const coupon = await repo.coupons.byCode(b.couponCode);
      if (coupon) await assertCouponUsable(userId, coupon, b.price.subtotal, { bookingId: b.id, now, cityId: b.cityId });
    }
    if (req.outcome === "success") await assertDiscountStillValid(userId, b);
    const ref = `pay_test_${randomCode(12, "abcdefghijkmnpqrstuvwxyz23456789")}`;
    await repo.payments.insert({
      id: ref,
      bookingId: id,
      provider: "test",
      method: req.method,
      status: req.outcome === "failure" ? "failed" : "success",
      amount: b.price.total,
      ref,
      createdAt: now.toISOString(),
    });
    if (req.outcome === "failure") {
      await repo.bookings.update(id, { status: "pending_payment" });
      return { outcome: "failed" as const, booking: (await repo.bookings.byId(id))! };
    }
    const updated = await repo.bookings.update(id, { status: "confirmed", holdExpiresAt: null, paymentRef: ref, paymentMethod: "online" });
    return { outcome: "success" as const, booking: updated! };
  });
  if (r.outcome === "success") {
    await grantEntitlements(id);
    queueNotification(id, "confirmed", { actor: "guest" });
  }
  return r;
}

// ---------------------------------------------------------------------------
// Pay at the venue
// ---------------------------------------------------------------------------

export interface PayAtVenueQuote {
  allowed: boolean;
  /** Why not, in the guest's words; null when allowed. */
  reason: string | null;
  /** What the guest will owe at the desk: the ticket value, with no convenience fee. */
  amount: number;
  /** A coupon on the hold that won't apply (coupons are platform-funded and need an online payment). */
  couponDropped: string | null;
  /** Shown only when the host accepts cash: how many lifetime no-shows the guest has and the limit. */
  noShows: number;
  limit: number;
}

/**
 * Whether this hold may be confirmed without paying online. The host must accept cash at the
 * venue, there must be something to pay, and the guest must be under the lifetime no-show limit.
 */
export async function payAtVenueQuote(b: Booking): Promise<PayAtVenueQuote> {
  const none = (reason: string, noShows = 0): PayAtVenueQuote => ({ allowed: false, reason, amount: 0, couponDropped: null, noShows, limit: NO_SHOW_LIMIT });
  if (!ACTIVE_HOLD.includes(b.status)) return none("This booking can't be changed");
  if (b.price.total <= 0) return none("This booking is free");
  const target = b.listingId ? await repo.listings.byId(b.listingId) : await repo.venues.byId(b.venueId!);
  const host = target ? await repo.hosts.byId(target.hostId) : null;
  if (!host || !acceptsPayAtVenue(host)) return none("This host takes online payments only");
  const noShows = (await repo.bookings.noShowCounts([b.userId])).get(b.userId) ?? 0;
  if (noShows >= NO_SHOW_LIMIT) return none(`Pay at venue is switched off for your account after ${noShows} missed bookings. Please pay online.`, noShows);
  return { allowed: true, reason: null, amount: b.price.subtotal, couponDropped: b.couponCode, noShows, limit: NO_SHOW_LIMIT };
}

/**
 * Confirm a hold with payment to be made in cash at the venue. Nothing goes through the gateway: the
 * booking is confirmed with the ticket value due, no convenience fee and no coupon. The host sees it
 * flagged, collects on arrival and marks it paid or a no-show.
 */
export async function payAtVenue(userId: string, id: string, now = new Date()) {
  await rateLimit(`pay:${userId}`, 20, 10 * 60_000, "Too many payment attempts. Please wait a few minutes.", now);
  const booking = await repo.transaction(async () => {
    const b = await ownBooking(userId, id);
    if (b.status === "expired") throw new ServiceError(410, "hold_expired", "Your hold expired. Please pick your tickets again.");
    const q = await payAtVenueQuote(b);
    if (!q.allowed) throw conflict(q.reason!, "pay_at_venue_not_allowed");
    const updated = (await repo.bookings.update(id, {
      status: "confirmed",
      holdExpiresAt: null,
      paymentRef: null,
      paymentMethod: "cash",
      couponCode: null,
      price: { subtotal: b.price.subtotal, discount: 0, convenienceFee: 0, gstOnFee: 0, total: q.amount, ...gstInside(b.items, q.amount) },
      amountDue: q.amount,
    }))!;
    await repo.bookingEvents.insert({ id: newId("be"), bookingId: id, kind: "pay_at_venue", actorUserId: userId, actorRole: "guest", data: { amount: q.amount, couponDropped: q.couponDropped }, createdAt: now.toISOString() });
    return updated;
  });
  await grantEntitlements(id);
  queueNotification(id, "confirmed", { actor: "guest" });
  return { outcome: "success" as const, booking };
}

export interface CancelQuote {
  allowed: boolean;
  refundAmount: number;
  refundPct: number;
  reason: string;
}

export async function cancelQuote(b: Booking, now = new Date()): Promise<CancelQuote> {
  if (b.status !== "confirmed" && b.status !== "requested") return { allowed: false, refundAmount: 0, refundPct: 0, reason: "This booking can't be cancelled" };
  const listing = b.listingId ? await repo.listings.byId(b.listingId) : null;
  const festival = !!listing && isFestival(listing);
  // A multi-day booking is measured from its EARLIEST day, whatever order its lines are in.
  const start = festival ? Math.min(new Date(b.startsAt).getTime(), ...b.items.filter((i) => i.startsAt).map((i) => new Date(i.startsAt!).getTime())) : new Date(b.startsAt).getTime();
  if (start <= now.getTime()) return { allowed: false, refundAmount: 0, refundPct: 0, reason: festival ? "This event has already started" : "This booking has already started" };
  // Once someone was let in, an add-on was used or a credit went onto a card, the order can't be undone as a whole.
  if (festival && (await festivalBookingUsed(b.id))) return { allowed: false, refundAmount: 0, refundPct: 0, reason: FESTIVAL_USED };
  const tplId = b.listingId ? listing?.templateId : (await repo.venues.byId(b.venueId!))?.templateId;
  const tpl = tplId ? await repo.templates.byId(tplId) : null;
  const policy = tpl?.cancellation ?? { policy: "none", hoursBefore: 0, refundPct: 0 };
  const hoursLeft = (start - now.getTime()) / 3_600_000;
  const refundBase = b.price.total - b.price.convenienceFee - b.price.gstOnFee;
  if (b.price.total === 0) return { allowed: true, refundAmount: 0, refundPct: 0, reason: "Free booking, cancel anytime" };
  // Bought on another site and imported by the organiser: that seller has the money, and the organiser's
  // records match theirs. The guest asks them; the organiser can cancel it from their console.
  if (b.importId) {
    const via = b.soldVia?.trim();
    return { allowed: false, refundAmount: 0, refundPct: 0, reason: `The organiser added this booking${via ? ` (sold via ${via})` : ""}. To cancel it or ask for a refund, contact them.` };
  }
  // An event shown from another platform: its own terms apply, not a tonite booking type's policy.
  if (isFromElsewhere(listing)) return { allowed: false, refundAmount: 0, refundPct: 0, reason: `${sourcePolicy(listing!.thingsToKnow)} To ask about a refund, contact support.` };
  if (isPayAtVenue(b)) {
    // Nothing came through the gateway, so there's nothing to refund; the policy window still applies.
    if (policy.policy !== "none" && hoursLeft < policy.hoursBefore) return { allowed: false, refundAmount: 0, refundPct: 0, reason: `Cancellations close ${policy.hoursBefore} h before the start` };
    const paid = (b.amountDue ?? 0) <= 0;
    return { allowed: true, refundAmount: 0, refundPct: 0, reason: paid ? "You paid at the venue, so any refund is between you and the host" : "Nothing has been paid yet, so there's nothing to refund. The spot is released for someone else." };
  }
  if (policy.policy === "none") return { allowed: false, refundAmount: 0, refundPct: 0, reason: "This booking is non-refundable" };
  if (hoursLeft < policy.hoursBefore)
    return { allowed: false, refundAmount: 0, refundPct: 0, reason: `Cancellations close ${policy.hoursBefore} h before the start` };
  // Recorded by the organiser's team (paid at their desk): the same rules, but nothing came through tonite, so
  // nothing is refunded from here (as when the organiser cancels it).
  if (b.source === "host" && !b.paymentRef)
    return { allowed: true, refundAmount: 0, refundPct: 0, reason: (b.amountDue ?? 0) > 0 ? "Nothing is refunded here: anything you paid the organiser is between you and them" : "You paid the organiser directly, so any refund is between you and them" };
  const pct = policy.policy === "full_until" ? 100 : policy.refundPct;
  return {
    allowed: true,
    refundAmount: Math.round(refundBase * pct) / 100,
    refundPct: pct,
    reason: pct === 100 ? "Full refund of the ticket price (fees are non-refundable)" : `${pct}% refund of the ticket price`,
  };
}

export async function cancelBooking(userId: string, id: string, now = new Date()) {
  const b = await ownBooking(userId, id);
  const q = await cancelQuote(b, now);
  if (!q.allowed) throw conflict(q.reason, "cancel_not_allowed");
  const festival = !!(await festivalListingOf(b));
  // Checked again inside the claim: someone may have been let in since the quote.
  let booking = await cancelWithRefund(id, [b.status], q.refundAmount, "guest_cancelled", now, festival ? async () => ((await festivalBookingUsed(id)) ? FESTIVAL_USED : null) : undefined);
  if ((b.amountDue ?? 0) > 0) booking = (await repo.bookings.update(id, { amountDue: 0 })) ?? booking;
  // After the status change, so a reader can't put the rows back (see revokeEntitlements).
  if (festival) await revokeEntitlements(id);
  await repo.bookingEvents.insert({ id: newId("be"), bookingId: id, kind: "cancelled", actorUserId: userId, actorRole: "guest", data: { refundAmount: q.refundAmount }, createdAt: now.toISOString() });
  queueNotification(id, "cancelled", { actor: "guest", refundAmount: q.refundAmount });
  return { booking, refundAmount: q.refundAmount };
}

// ---------------------------------------------------------------------------
// Rescheduling
// ---------------------------------------------------------------------------

export interface RescheduleQuote {
  allowed: boolean;
  reason: string;
  /** How the guest picks the new time: a court slot of the same length, or another date of the listing. */
  mode: "slot" | "session" | null;
  movesLeft: number;
  policy: { hoursBefore: number; maxTimes: number };
}

/** What the applicable policy (host override, else booking type) says about moving this booking now. */
export async function rescheduleQuote(b: Booking, now = new Date()): Promise<RescheduleQuote> {
  const none = (reason: string, policy = { hoursBefore: 0, maxTimes: 0 }): RescheduleQuote => ({ allowed: false, reason, mode: null, movesLeft: 0, policy });
  if (b.status !== "confirmed" && b.status !== "requested") return none("This booking can't be moved");
  const start = new Date(b.startsAt).getTime();
  if (start <= now.getTime()) return none("This booking has already started");
  const target = b.listingId ? await repo.listings.byId(b.listingId) : await repo.venues.byId(b.venueId!);
  const host = target ? await repo.hosts.byId(target.hostId) : null;
  const tpl = target ? await repo.templates.byId(target.templateId) : null;
  if (!target || !host || !tpl) return none("This booking can't be moved");
  if (b.listingId && isFromElsewhere(target)) return none("Changes to this booking follow the organiser's terms. Contact support to ask.");
  if (b.listingId && isFestival(target as Listing)) return none(FESTIVAL_FIXED_DAYS);
  const policy = effectiveReschedule(host, tpl);
  const pol = { hoursBefore: policy.hoursBefore, maxTimes: policy.maxTimes };
  if (!policy.allowed) return none("Rescheduling isn't available for this booking", pol);
  const mode: RescheduleQuote["mode"] = b.kind === "venue" ? "slot" : "session";
  if (mode === "session") {
    const inv = (await loadInventory([target as Listing], now)).get(target.id);
    if (!inv || inv.upcoming.filter((s) => s.id !== b.items[0]?.sessionId).length === 0) return none("There's no other date to move to", pol);
    if (b.items.some((i) => i.ticketTypeId && inv.tickets.find((t) => t.id === i.ticketTypeId)?.sessionId)) return none("These tickets are for a specific date", pol);
  }
  const used = b.rescheduledCount ?? 0;
  if (used >= policy.maxTimes) return none(policy.maxTimes === 1 ? "This booking has already been moved once" : `This booking has already been moved ${policy.maxTimes} times`, pol);
  const hoursLeft = (start - now.getTime()) / 3_600_000;
  if (hoursLeft < policy.hoursBefore) return none(`Changes close ${policy.hoursBefore} h before the start`, pol);
  return {
    allowed: true,
    reason: mode === "slot" ? "Move to another slot of the same length at the same or a lower price. Any difference isn't refunded." : "Move to another date. Your tickets stay the same.",
    mode,
    movesLeft: policy.maxTimes - used,
    policy: pol,
  };
}

/**
 * Move a booking. Availability is re-checked and the booking updated in one transaction. Guests are
 * bound by the policy; the host console passes `byHost` (any time, any number of moves, courts of
 * the same sport, and no price ceiling since they settle differences by hand).
 */
export async function rescheduleBooking(
  id: string,
  req: RescheduleRequest,
  who: { userId: string | null; byHost?: { ctxUserId: string } },
  now = new Date(),
): Promise<{ booking: Booking; from: string }> {
  const result = await repo.transaction(async () => {
    const b = await repo.bookings.byId(id);
    if (!b || (who.userId && b.userId !== who.userId)) throw notFound("Booking not found");
    if (!who.byHost) {
      const q = await rescheduleQuote(b, now);
      if (!q.allowed) throw conflict(q.reason, "reschedule_not_allowed");
    } else if (b.status !== "confirmed" && b.status !== "requested") throw conflict("This booking can't be moved");
    const from = b.startsAt;
    let patch: Partial<Booking>;
    if ("sessionId" in req) {
      if (b.kind !== "venue" && b.listingId) {
        const listing = (await repo.listings.byId(b.listingId))!;
        // Guests are stopped by the quote; this also stops the host console (which skips it).
        if (isFestival(listing)) throw conflict(FESTIVAL_FIXED_DAYS, "reschedule_not_allowed");
        const tpl = (await repo.templates.byId(listing.templateId))!;
        const ticketLines = b.items.filter((i) => i.ticketTypeId);
        if (ticketLines.some((i) => i.sessionId === req.sessionId)) throw badRequest("That's the date you already have");
        const lines = await buildTicketLines(listing, tpl, { sessionId: req.sessionId, tickets: ticketLines.map((i) => ({ ticketTypeId: i.ticketTypeId!, qty: i.qty })) }, now, { ignoreOrderLimits: true });
        if (Math.abs(lines.subtotal - ticketLines.reduce((s, i) => s + i.qty * i.unitPrice, 0)) > 0.005) throw conflict("Those tickets are priced differently on that date", "price_changed");
        patch = { items: [...lines.items, ...b.items.filter((i) => !i.ticketTypeId)], startsAt: lines.startsAt, endsAt: lines.endsAt };
      } else throw badRequest("Pick a slot for this booking");
    } else {
      const court = courtItem(b);
      if (b.kind !== "venue" || !court || !b.venueId) throw badRequest("Pick a date for this booking");
      const venue = (await repo.venues.byId(b.venueId))!;
      const mins = (new Date(court.endsAt!).getTime() - new Date(court.startsAt!).getTime()) / 60_000;
      const resourceId = req.resourceId ?? court.resourceId!;
      if (resourceId !== court.resourceId) {
        const [a, c] = await Promise.all([repo.venues.resources([venue.id]).then((rs) => rs.find((r) => r.id === court.resourceId)), repo.venues.resources([venue.id]).then((rs) => rs.find((r) => r.id === resourceId))]);
        if (!a || !c || a.sport !== c.sport) throw badRequest("Pick a court for the same sport");
      }
      const rule0 = (await repo.venues.slotRules([resourceId]))[0];
      if (!who.byHost && (!rule0 || !bookableDates(rule0, now).includes(req.date))) throw badRequest("That date can't be booked yet");
      const line = await buildCourtLine(venue, { resourceId, date: req.date, startMins: req.startMins, endMins: req.startMins + mins }, now, { exceptBookingId: b.id, wholeDay: !!who.byHost, advanceDays: who.byHost ? 365 : undefined, ignoreMax: !!who.byHost });
      if (line.startsAt === court.startsAt && line.item.resourceId === court.resourceId) throw badRequest("That's the slot you already have");
      if (!who.byHost && line.subtotal > court.unitPrice + 0.005) throw conflict("Pick a slot at the same or a lower price", "price_changed");
      if (who.byHost && new Date(line.endsAt).getTime() <= now.getTime()) throw badRequest("That time has already passed");
      // Keep the price the guest paid; the court line records the new time at the original rate.
      patch = { items: [{ ...line.item, unitPrice: court.unitPrice }, ...b.items.filter((i) => i !== court)], startsAt: line.startsAt, endsAt: line.endsAt, title: line.title };
    }
    const updated = (await repo.bookings.update(b.id, { ...patch, rescheduledCount: (b.rescheduledCount ?? 0) + 1, rescheduledFrom: b.rescheduledFrom ?? from }))!;
    await repo.bookingEvents.insert({
      id: newId("be"),
      bookingId: b.id,
      kind: "rescheduled",
      actorUserId: who.byHost?.ctxUserId ?? who.userId,
      actorRole: who.byHost ? "host" : "guest",
      data: { from, to: updated.startsAt },
      createdAt: now.toISOString(),
    });
    return { booking: updated, from };
  });
  queueNotification(id, "rescheduled", { actor: who.byHost ? "host" : "guest", dedupe: `rescheduled:${result.booking.rescheduledCount}`, oldStartsAt: result.from });
  return result;
}

export interface RescheduleOptions {
  quote: RescheduleQuote;
  /** Court bookings: dates in the public window and that date's slots for the same court. */
  dates: { date: string; label: string; weekday: string; day: string }[];
  date: string | null;
  durationMins: number;
  maxPrice: number;
  slots: { startMins: number; endMins: number; price: number; peak: boolean; ok: boolean; why: string | null; current: boolean }[];
  /** Listing bookings: other dates with room for the same tickets. */
  sessions: { id: string; startsAt: string; endsAt: string; label: string; remaining: number; ok: boolean; current: boolean }[];
}

/** Everything the guest needs to pick a new time, with each option marked possible or not and why. */
export async function rescheduleOptions(userId: string, id: string, date?: string, now = new Date()): Promise<RescheduleOptions> {
  const b = await ownBooking(userId, id);
  const quote = await rescheduleQuote(b, now);
  const empty: RescheduleOptions = { quote, dates: [], date: null, durationMins: 0, maxPrice: 0, slots: [], sessions: [] };
  if (!quote.allowed) return empty;
  if (quote.mode === "slot") {
    const court = courtItem(b)!;
    const venue = (await repo.venues.byId(b.venueId!))!;
    const resource = (await repo.venues.resources([venue.id])).find((r) => r.id === court.resourceId)!;
    const rule = (await repo.venues.slotRules([resource.id]))[0];
    const dates = bookableDates(rule, now);
    const day = date && dates.includes(date) ? date : dates[0];
    const durationMins = (new Date(court.endsAt!).getTime() - new Date(court.startsAt!).getTime()) / 60_000;
    const all = await courtSlots(resource, rule, day, now, { exceptBookingId: b.id });
    const cur = fromISO(court.startsAt!);
    const slots = all.map((s) => {
      const inside = all.filter((x) => x.startMins >= s.startMins && x.endMins <= s.startMins + durationMins);
      const covered = inside.length ? inside[inside.length - 1].endMins - inside[0].startMins : 0;
      const price = inside.reduce((sum, x) => sum + x.price, 0);
      const current = cur.ymd === day && cur.mins === s.startMins;
      let why: string | null = null;
      if (current) why = "Your current slot";
      else if (s.status === "past") why = "Past";
      else if (covered !== durationMins || inside.some((x) => x.status !== "available")) why = s.status === "available" ? "Not enough free time after this" : "Taken";
      else if (price > court.unitPrice + 0.005) why = "Costs more than your booking";
      return { startMins: s.startMins, endMins: s.startMins + durationMins, price, peak: s.peak, ok: why === null, why, current };
    });
    return { ...empty, dates: dates.map((d) => ({ date: d, ...dateStripParts(d), label: formatDay(d, now) })), date: day, durationMins, maxPrice: court.unitPrice, slots };
  }
  const listing = (await repo.listings.byId(b.listingId!))!;
  const inv = (await loadInventory([listing], now)).get(listing.id)!;
  const qty = b.items.filter((i) => i.ticketTypeId).reduce((s, i) => s + i.qty, 0);
  const currentId = b.items.find((i) => i.sessionId)?.sessionId ?? null;
  return {
    ...empty,
    sessions: inv.upcoming.map((s) => ({ id: s.id, startsAt: s.startsAt, endsAt: s.endsAt, label: s.label, remaining: s.remaining, ok: s.id !== currentId && s.remaining >= qty, current: s.id === currentId })),
  };
}

/** Guest-side: the booking must be theirs. */
export async function rescheduleMyBooking(userId: string, id: string, req: RescheduleRequest, now = new Date()) {
  await rateLimit(`reschedule:${userId}`, 10, 10 * 60_000, "Too many changes. Please wait a few minutes.", now);
  return rescheduleBooking(id, req, { userId }, now);
}

export interface BookingView extends Booking {
  href: string | null;
  citySlug: string;
  tone: number;
  dateYmd: string;
  cancel: CancelQuote;
  reschedule: RescheduleQuote;
  /** For an unpaid hold: whether the guest may confirm now and pay in cash on arrival. */
  payAtVenue: PayAtVenueQuote;
  /** Booked online, to be paid (or already paid) in cash at the venue. */
  dueAtVenue: boolean;
  /** "Event", "Meetup", "Workshop"… or "Court" (wireframe 15 overline) */
  kindLabel: string;
  /** Row heading: the listing title, or "Pickleball · Court 1" for courts */
  heading: string;
  /** Only on bookings for a multi-day event (`listing.festival.enabled`): the lines by day and what has been used. */
  festival?: FestivalBookingView;
  /** The host selling this ticket when its own Razorpay account takes (or took) the money; absent when tonite does (./seller.ts). */
  soldBy?: string;
}

/** What one entitlement of a booking has come to: let in / used, moved onto a tap card, or still unused. */
export interface FestivalUse {
  kind: Entitlement["kind"];
  itemKey: string;
  label: string;
  /** From a season pass rather than a day ticket. */
  fromPass: boolean;
  qty: number;
  /** Admitted at the gate (entry) or used straight from the QR (add-ons). */
  used: number;
  /** Add-on credits moved onto a tap card (spent from there). */
  onCard: number;
  left: number;
}

export interface FestivalBookingDay extends FestivalDayGroup {
  /** Has this day's session finished. */
  over: boolean;
  /** What the booking gives its holder on this day; null when not loaded (lists) or not confirmed. */
  uses: FestivalUse[] | null;
}

export interface FestivalBookingView {
  /** "23–26 Dec", "23, 26 Dec" or "Wed, 23 Dec": the days this booking admits on. */
  dateLabel: string;
  dayCount: number;
  /** IST dates of the first and last day covered. */
  firstYmd: string;
  lastYmd: string;
  /** Includes a pass that admits on every day. */
  pass: boolean;
  /** One group per day (date order); a last group with `sessionId: null` carries the pass line and any-day credits. */
  days: FestivalBookingDay[];
}

/**
 * The multi-day view of a festival booking: its lines grouped by day and, with `status`, what has
 * been used so far (read from entitlements, which are created on demand for confirmed bookings).
 */
async function festivalView(b: Booking, listing: Listing, now: Date, status: boolean): Promise<FestivalBookingView> {
  const [sessions, tickets] = await Promise.all([repo.listings.sessions([listing.id]), repo.listings.ticketTypes([listing.id])]);
  const byStart = [...sessions].sort((a, c) => a.startsAt.localeCompare(c.startsAt));
  const kindOf = (id: string | null) => tickets.find((t: TicketType) => t.id === id);
  const pass = b.items.some((i) => {
    const t = kindOf(i.ticketTypeId);
    return !!t && t.kind === "pass" && (t.includes?.entryAllDays ?? true);
  });
  const groups = groupByDay(b.items.filter((i) => i.ticketTypeId), byStart);

  let ents: Entitlement[] | null = null;
  const onCard = new Map<string, number>();
  if (status) {
    ents = await ensureEntitlements(b.id);
    if (ents.length) {
      for (const r of await repo.festival.redemptions.listByEntitlements(ents.map((e) => e.id))) if (r.kind === "load_card") onCard.set(r.entitlementId, (onCard.get(r.entitlementId) ?? 0) + r.qty);
    }
  }
  const useOf = (e: Entitlement): FestivalUse => {
    const card = Math.min(e.used, onCard.get(e.id) ?? 0);
    return { kind: e.kind, itemKey: e.itemKey, label: e.label, fromPass: e.source === "pass", qty: e.qty, used: e.used - card, onCard: card, left: Math.max(0, e.qty - e.used) };
  };

  // Admission first, then the extras in the order they were bought.
  const usesOf = (sessionId: string | null) => (ents ? ents.filter((e) => e.sessionId === sessionId).sort((x, y) => Number(y.kind === "entry") - Number(x.kind === "entry")).map(useOf) : null);

  // Every day the booking touches: days with a line, plus (for a pass) every day of the event.
  const dayIds = new Set<string>(groups.filter((g) => g.sessionId).map((g) => g.sessionId!));
  if (pass) for (const s of byStart) dayIds.add(s.id);
  for (const e of ents ?? []) if (e.sessionId) dayIds.add(e.sessionId);
  const t = now.getTime();
  const day = (s: Pick<Session, "id" | "label" | "startsAt" | "endsAt">): FestivalBookingDay => {
    const g = groups.find((x) => x.sessionId === s.id);
    return {
      ...(g ?? { sessionId: s.id, label: s.label, ymd: fromISO(s.startsAt).ymd, startsAt: s.startsAt, endsAt: s.endsAt, lines: [] }),
      over: new Date(s.endsAt).getTime() <= t,
      uses: usesOf(s.id),
    };
  };
  const days: FestivalBookingDay[] = byStart.filter((s) => dayIds.has(s.id)).map(day);
  // Lines for a day that has since been removed from the event still show, under their own date.
  for (const g of groups) if (g.sessionId && !days.some((d) => d.sessionId === g.sessionId)) days.push({ ...g, over: !!g.endsAt && new Date(g.endsAt).getTime() <= t, uses: usesOf(g.sessionId) });
  days.sort((a, c) => (a.startsAt ?? "").localeCompare(c.startsAt ?? ""));

  const whole = groups.find((g) => g.sessionId === null);
  const anyDay = (ents ?? []).filter((e) => e.sessionId === null);
  if (whole || anyDay.length) days.push({ ...(whole ?? { sessionId: null, label: "All days", ymd: null, startsAt: null, endsAt: null, lines: [] }), over: false, uses: usesOf(null) });

  const ymds = days.filter((d) => d.ymd).map((d) => d.ymd!);
  const first = ymds[0] ?? fromISO(b.startsAt).ymd;
  const last = ymds[ymds.length - 1] ?? fromISO(b.endsAt).ymd;
  return { dateLabel: daysLabel(ymds.length ? ymds : [first, last]), dayCount: Math.max(1, ymds.length), firstYmd: first, lastYmd: last, pass, days };
}

async function toView(b: Booking, now: Date, opts: { festivalStatus?: boolean; seller?: boolean } = {}): Promise<BookingView> {
  const city = await repo.cities.byId(b.cityId);
  const soldBy = opts.seller ? await bookingSeller(b) : null;
  let href: string | null = null;
  let kindLabel = b.kind === "venue" ? "Court" : "Event";
  let heading = b.title;
  let festival: FestivalBookingView | undefined;
  const cats = await repo.categories.list();
  if (b.listingId) {
    const l = await repo.listings.byId(b.listingId);
    if (l) {
      if (isFestival(l)) festival = await festivalView(b, l, now, !!opts.festivalStatus);
      href = l.visibility === "private" ? (l.shareToken ? `/x/${l.shareToken}` : null) : `/${city?.slug}/e/${l.slug}`;
      kindLabel = cats.find((c) => c.id === l.categoryId)?.singular ?? kindLabel;
    }
  } else if (b.venueId) {
    const v = await repo.venues.byId(b.venueId);
    if (v) href = `/${city?.slug}/v/${v.slug}`;
    const resId = b.items.find((i) => i.resourceId)?.resourceId;
    const res = resId ? (await repo.venues.resources([b.venueId])).find((r) => r.id === resId) : undefined;
    if (res) heading = `${cats.find((c) => c.slug === res.sport)?.name ?? res.sport} · ${res.name}`;
  }
  return {
    ...b,
    href,
    citySlug: city?.slug ?? "",
    tone: toneFor(b.listingId ?? b.venueId ?? b.id),
    dateYmd: fromISO(b.startsAt).ymd,
    cancel: await cancelQuote(b, now),
    reschedule: await rescheduleQuote(b, now),
    payAtVenue: ACTIVE_HOLD.includes(b.status) ? await payAtVenueQuote(b) : { allowed: false, reason: null, amount: 0, couponDropped: null, noShows: 0, limit: NO_SHOW_LIMIT },
    dueAtVenue: isPayAtVenue(b),
    kindLabel,
    heading,
    // Left out entirely for every other booking, so their views are exactly what they were.
    ...(festival ? { festival } : {}),
    ...(soldBy ? { soldBy } : {}),
  };
}

export async function getMyBooking(userId: string, id: string, now = new Date()) {
  return toView(await ownBooking(userId, id), now, { festivalStatus: true, seller: true });
}

export async function listMyBookings(userId: string, now = new Date()) {
  const all = (await repo.bookings.listByUser(userId)).filter((b) => b.status !== "held" && b.status !== "pending_payment" && b.status !== "expired" && b.status !== "failed");
  const views = await Promise.all(all.map((b) => toView(b, now)));
  const t = now.getTime();
  return {
    upcoming: views.filter((b) => (b.status === "confirmed" || b.status === "requested") && new Date(b.endsAt).getTime() > t).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    past: views.filter((b) => b.status === "checked_in" || b.status === "no_show" || ((b.status === "confirmed" || b.status === "requested") && new Date(b.endsAt).getTime() <= t)).sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    cancelled: views.filter((b) => b.status === "cancelled" || b.status === "refunded").sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
  };
}

/** Apply or remove a coupon on a held booking (re-prices server-side). */
export async function applyCoupon(userId: string, id: string, code: string | null) {
  const b = await ownBooking(userId, id);
  if (!ACTIVE_HOLD.includes(b.status)) throw conflict("This booking can't be changed");
  if (code) await rateLimit(`coupon:${userId}`, 15, 10 * 60_000, "Too many coupon attempts. Please wait a few minutes.");
  const coupon = code ? await repo.coupons.byCode(code) : null;
  if (code && !coupon) throw badRequest("That coupon code isn't valid", "coupon_invalid");
  if (coupon) await assertCouponUsable(userId, coupon, b.price.subtotal, { bookingId: b.id, cityId: b.cityId });
  const tplId = b.listingId ? (await repo.listings.byId(b.listingId))?.templateId : (await repo.venues.byId(b.venueId!))?.templateId;
  const tpl = (await repo.templates.byId(tplId!))!;
  // Removing a coupon brings the automatic discount back; adding one only helps if it takes more off.
  const hostId = await bookingHostId(b);
  const auto = hostId ? await ticketDiscount(userId, { hostId, targetId: (b.listingId ?? b.venueId)!, subtotal: b.price.subtotal, bookingId: b.id }) : null;
  const price = computePrice(b.price.subtotal, tpl.fees, coupon, auto, b.items);
  if (coupon && price.discountRule)
    throw badRequest(`You already have a bigger discount: ${price.discountRule.name} takes ${formatINR(price.discountRule.amount)} off, ${coupon.code} would take ${formatINR(couponAmount(b.price.subtotal, coupon))}. Only one can be used.`, "coupon_smaller");
  return repo.bookings.update(id, { couponCode: coupon?.code ?? null, price });
}

/** Review screen edits (wireframe 12): who the booking is for, while it's still held. */
export async function updateAttendee(userId: string, id: string, attendee: NonNullable<Booking["attendee"]>) {
  const b = await ownBooking(userId, id);
  if (!ACTIVE_HOLD.includes(b.status)) throw conflict("This booking can't be changed");
  if (attendee.name.trim().length < 2) throw badRequest("Please enter a name");
  if (!/^[6-9]\d{9}$/.test(attendee.phone)) throw badRequest("Enter a valid 10-digit mobile number");
  const listing = b.listingId ? await repo.listings.byId(b.listingId) : null;
  for (const f of listing?.formFields.filter((f) => f.required) ?? []) {
    if (!attendee.answers?.[f.id]) throw badRequest(`${f.label} is required`);
  }
  return repo.bookings.update(id, { attendee: { ...attendee, name: attendee.name.trim() } });
}
