import "server-only";
import type { z } from "zod";
import type { Booking, BookingItem, JourneyTemplate, Listing, OpsSellResult, OpsSellSchema, PriceBreakdown, User } from "@/contracts";
import { repo } from "@/repositories";
import { newId, randomCode } from "@/lib/crypto";
import { bestDiscount, counterRules } from "@/lib/discounts/engine";
import { passAdmits, priceFestivalCart, type HeldEntry } from "@/lib/festival/cart";
import type { TicketLines } from "../booking-items";
import { notFound, ServiceError } from "../errors";
import { loadInventory } from "../inventory";
import { isSharedWalkIn, opsDay } from "./config";
import { ensureEntitlements } from "./entitlements";
import { guestView } from "./guest";
import { buildFestivalLines, ENTITLED } from "./lines";
import { assertOps, opsBooth, withOpsRequest, type OpsContext } from "./ops-context";
import { assertVersion, opsError, r2, sameMoney, staleCatalog } from "./state";
import { tagKeysFor, tagLabelsFor } from "./tags";
import { applyCreditLoad, assertCardUsable, cardView, freshEntryMode, writeOpsEvent, type OpsRun } from "./wallet";
import { entryOnCard } from "@/contracts";

/**
 * Counter sales: entry for a walk-in, an add-on for someone already inside, a pass. Recorded the way
 * the host console records a walk-in (`createHostBooking`): a confirmed booking with source `host`,
 * the payment method and note, an offline payment row and a `created` booking event; no convenience
 * fee. Counter prices (`counterPrice ?? price`), priced here from the database.
 *
 * The money of a sale is NOT written to the card ledger (it isn't card money). It is on the booking,
 * its payment row and the `sale` ops event, which is what the handover sheet reads.
 */

/** Counter bookings carry no platform fee: the guest pays the ticket value, nothing on top (same as host bookings). */
const counterPrice = (subtotal: number): PriceBreakdown => ({ subtotal: r2(subtotal), discount: 0, convenienceFee: 0, gstOnFee: 0, total: r2(subtotal) });

const blankUser = (ctx: OpsContext, phone: string, name: string): User => ({ id: newId("u"), phone, name, gender: null, dob: null, cityId: ctx.host.cityId, interests: [], role: "user", saved: [], following: [], createdAt: new Date().toISOString() });

/**
 * The account a counter sale belongs to when it isn't for an existing guest (mirrors host-ops
 * `guestAccount`): with a phone number that person's account, created if needed so the booking shows
 * up when they log in; without one the host's shared walk-in account, which can't log in.
 * Runs before the request's transaction: an account existing is harmless, and a duplicate insert
 * (two counters, same new number) must not abort the sale.
 */
async function counterAccount(ctx: OpsContext, customer: { name: string; phone?: string } | undefined): Promise<User> {
  const phone = customer?.phone || `walkin-${ctx.host.id}`.slice(0, 60);
  const name = customer?.phone ? customer.name : `Walk-in guests · ${ctx.host.brandName}`;
  const found = await repo.users.byPhone(phone);
  if (found) return found;
  try {
    return await repo.users.insert(blankUser(ctx, phone, name));
  } catch (e) {
    const raced = await repo.users.byPhone(phone);
    if (raced) return raced;
    throw e;
  }
}

/**
 * `buildFestivalLines` for a phone-less walk-in buying more against their booking. The shared
 * walk-in account holds no entry as far as `heldEntry` is concerned (it is many strangers), so an
 * add-on for someone already inside would be refused. Here the entry they hold is read from THEIR
 * booking alone and the same cart rules (`priceFestivalCart`) are applied.
 */
async function walkInLines(listing: Listing, tpl: JourneyTemplate, booking: Booking, tickets: { ticketTypeId: string; qty: number }[], now: Date): Promise<TicketLines> {
  const inv = (await loadInventory([listing], now)).get(listing.id)!;
  const held: HeldEntry = { pass: false, entryDays: [] };
  for (const it of booking.items) {
    const t = inv.tickets.find((x) => x.id === it.ticketTypeId);
    if (!t) continue;
    if (passAdmits(t)) held.pass = true;
    const day = it.sessionId ?? t.sessionId;
    if (t.kind === "entry" && day && !held.entryDays.includes(day)) held.entryDays.push(day);
  }
  const cart = priceFestivalCart(inv.tickets, inv.sessions, tickets, { channel: "counter", now, maxPerType: tpl.rules.maxPerOrder, ignoreOrderLimits: true, held });
  const problem = cart.issues[0];
  if (problem) throw new ServiceError(problem.status, problem.status === 409 ? problem.code : "bad_request", problem.message, { ticketTypeId: problem.ticketTypeId, issues: cart.issues });
  const items: BookingItem[] = cart.lines.map((l) => ({ ticketTypeId: l.ticketTypeId, sessionId: l.sessionId, resourceId: null, startsAt: l.startsAt, endsAt: l.endsAt, label: l.label, qty: l.qty, unitPrice: l.unitPrice }));
  return { items, subtotal: cart.total, startsAt: cart.startsAt!, endsAt: cart.endsAt!, session: null };
}

/**
 * Sell at the counter. Who it is for:
 * - `bookingId` (from a scan): the same guest as that booking. A NEW booking for the same account
 *   (bookings are never appended to), so it shows under their QR and cards.
 * - else `customer.phone`: that person's account (created if needed).
 * - else: the host's shared walk-in account.
 *
 * `expectedTotal` is the money collected: the counter total, or for a complimentary sale 0 (the
 * priced total is accepted too, since nothing is collected either way).
 * With `cardUid` of an issued card, the add-ons just bought go straight onto it as credits.
 */
export async function sellAtCounter(ctx: OpsContext, input: z.infer<typeof OpsSellSchema>, now = new Date()): Promise<OpsSellResult> {
  assertOps(ctx, "sell", input.boothId);
  if (input.method === "complimentary") assertOps(ctx, "comp_topup");
  const listingId = ctx.listing.id;
  const account = input.bookingId ? null : await counterAccount(ctx, input.customer);
  return withOpsRequest(ctx, input.idempotencyKey, "sell", async () => {
    const booth = input.boothId ? await opsBooth(ctx, input.boothId, "sell") : null;
    const run: OpsRun = { ctx, now, requestId: input.idempotencyKey, boothId: booth?.id ?? null };

    let existing: Booking | null = null;
    if (input.bookingId) {
      existing = await repo.bookings.byId(input.bookingId);
      if (!existing || existing.listingId !== listingId) throw notFound("Booking not found for this event");
      if (!ENTITLED.includes(existing.status)) throw opsError("booking_invalid", "That booking isn't confirmed, so nothing can be added for its guest");
    }
    const user = existing ? await repo.users.byId(existing.userId) : account;
    if (!user) throw notFound("That guest's account wasn't found");
    const shared = isSharedWalkIn(user);

    await assertVersion(ctx, input.version, now);
    const listing = (await repo.listings.byId(listingId)) ?? ctx.listing;
    const tpl = (await repo.templates.byId(listing.templateId))!;
    const lines =
      shared && existing
        ? await walkInLines(listing, tpl, existing, input.lines, now)
        : await buildFestivalLines(listing, tpl, { tickets: input.lines }, now, { channel: "counter", userId: shared ? null : user.id, ignoreOrderLimits: true });
    const comp = input.method === "complimentary";
    // The organiser's ticket discounts apply at the counter too (a platform rule doesn't: no platform money is in a counter sale).
    // The screen knows the rules for everyone; a member tag is known only here, from the buyer's number, and is confirmed once.
    const where = { target: "tickets" as const, listingId, hostId: ctx.host.id };
    const rules = comp ? [] : counterRules(await repo.discounts.rules.forSale(ctx.host.id), listingId, ctx.host.id);
    const buyerPhone = shared ? input.customer?.phone || existing?.attendee?.phone : user.phone;
    const open = bestDiscount(rules, lines.subtotal, where);
    const discount = rules.some((r) => r.audience === "tag") ? bestDiscount(rules, lines.subtotal, { ...where, hostTags: await tagKeysFor(ctx, buyerPhone) }) : open;
    const total = comp ? 0 : r2(lines.subtotal - (discount?.amount ?? 0));
    const openTotal = r2(lines.subtotal - (open?.amount ?? 0));
    if (!comp && discount && !sameMoney(openTotal, total) && sameMoney(input.expectedTotal, openTotal))
      throw opsError("discount_applies", `${discount.name}: ₹${discount.amount} off. New total ₹${total}.`, { discount, listed: r2(lines.subtotal), was: openTotal, total, memberTags: await tagLabelsFor(ctx, buyerPhone) });
    if (!sameMoney(input.expectedTotal, total) && !(comp && sameMoney(input.expectedTotal, lines.subtotal))) throw await staleCatalog(ctx, now, "The total changed. Check the new total and confirm again.");

    const code = "LCL" + randomCode(6);
    const name = input.customer?.name || existing?.attendee?.name || (shared ? "" : user.name ?? "") || "Walk-in";
    const phone = input.customer?.phone || existing?.attendee?.phone || (shared ? "" : user.phone);
    const booking = await repo.bookings.insert({
      id: "bk_" + code,
      code,
      userId: user.id,
      kind: "listing",
      listingId,
      venueId: null,
      cityId: listing.cityId,
      title: listing.title,
      venueName: listing.venueName ?? "Venue to be shared",
      status: "confirmed",
      items: comp ? lines.items.map((i) => ({ ...i, unitPrice: 0 })) : lines.items,
      price: comp || !discount ? counterPrice(total) : { subtotal: r2(lines.subtotal), discount: discount.amount, discountRule: { ...discount, fundedBy: "host" }, convenienceFee: 0, gstOnFee: 0, total },
      couponCode: null,
      attendee: { name, phone, answers: {} },
      startsAt: lines.startsAt,
      endsAt: lines.endsAt,
      holdExpiresAt: null,
      createdAt: now.toISOString(),
      paymentRef: null,
      source: "host",
      paymentMethod: input.method,
      amountDue: 0,
      notes: input.note || null,
      createdBy: ctx.user.id,
    });
    if (!comp && total > 0) await repo.payments.insert({ id: newId("pay"), bookingId: booking.id, provider: "offline", method: input.method, status: "success", amount: total, ref: "", createdAt: now.toISOString() });
    await repo.bookingEvents.insert({ id: newId("be"), bookingId: booking.id, kind: "created", actorUserId: ctx.user.id, actorRole: "host", data: { source: "host", channel: "counter", paymentMethod: input.method, price: total, boothId: run.boothId }, createdAt: now.toISOString() });

    const entitlements = await ensureEntitlements(booking.id);
    let card = input.cardUid ? await repo.festival.cards.byUid(listingId, input.cardUid) : null;
    if (card) {
      await assertCardUsable(card);
      // A card nobody is linked to yet becomes this guest's card.
      if (!card.userId && !card.bookingId) card = (await repo.festival.cards.update(card.id, { bookingId: booking.id, userId: shared ? null : user.id })) ?? card;
      // Add-ons always; entry too when the event keeps entry on the card.
      const withEntry = entryOnCard(await freshEntryMode(ctx));
      const addons = entitlements.filter((e) => (e.kind === "addon" || (withEntry && e.kind === "entry" && !!e.sessionId)) && e.qty - e.used > 0).map((e) => ({ entitlementId: e.id, qty: e.qty - e.used }));
      if (addons.length) card = await applyCreditLoad(run, card, addons, { trusted: true });
    }
    await writeOpsEvent(run, "sale", { cardId: card?.id ?? null, bookingId: booking.id }, {
      code,
      total,
      /** The list price before any discount. Reports read it only for a complimentary sale (what was given away). */
      value: r2(lines.subtotal),
      discount: !comp && discount ? { name: discount.name, amount: discount.amount } : null,
      method: input.method,
      day: opsDay(now),
      items: lines.items.map((i) => ({ name: i.label, qty: i.qty, unitPrice: i.unitPrice })),
      note: input.note || null,
      requestId: run.requestId,
    });
    const view = await guestView(ctx, { bookingId: booking.id }, now);
    return { bookingId: booking.id, code, total, card: card ? await cardView(ctx, card, now) : null, booking: view! };
  });
}
