import "server-only";
import type { z } from "zod";
import { CASH_PURSE, type OpsBookingView, type OpsCardSummary, type OpsFindGuestResult, type OpsFindGuestSchema, type OpsGuestTagSchema } from "@/contracts";
import { phoneKey, tagKey, tagLabel } from "@/lib/discounts/engine";
import { LOOKUP_HINT } from "@/lib/ops/lookup";
import { repo } from "@/repositories";
import { badRequest, notFound } from "../errors";
import { readLookup } from "../lookup";
import { isSharedWalkIn } from "./config";
import { guestsByPhone, guestView } from "./guest";
import type { OpsContext } from "./ops-context";
import { assertAnyOps, LOOKUP_PERMISSIONS, opsError, TAG_PERMISSIONS } from "./state";
import { knownTags } from "./tags";
import { writeOpsEvent } from "./wallet";

/**
 * The box office: people walk up with a booking (they show the QR or say the booking ID or their mobile
 * number) or with nothing (a walk-in). `findGuest` turns what they say into the guest: everything they
 * hold across all their bookings for the event, and their cards. Selling more is `sellAtCounter`,
 * adding money `topupCard`, and linking a card with everything on it `issueCard` / `loadCredits`.
 */

export async function findGuest(ctx: OpsContext, input: z.infer<typeof OpsFindGuestSchema>, now = new Date()): Promise<OpsFindGuestResult> {
  assertAnyOps(ctx, [...LOOKUP_PERMISSIONS, "sell"]);
  return searchGuests(ctx, input, now);
}

/**
 * `findGuest` without its permission check, for callers that have made their own (an event stall finding whose
 * add-on to use; the issue and sell screens). The query is read as everywhere else (lib/ops/lookup.ts): a booking ID
 * in any form, or a mobile number.
 */
export async function searchGuests(ctx: OpsContext, input: z.infer<typeof OpsFindGuestSchema>, now = new Date()): Promise<OpsFindGuestResult> {
  const listingId = ctx.listing.id;
  const q = await readLookup(input.query);
  if (!q) throw badRequest(LOOKUP_HINT);
  if (q.by === "code") {
    const booking = await repo.bookings.byCode(q.value);
    const view = booking && booking.listingId === listingId ? await guestView(ctx, { bookingId: booking.id }, now) : null;
    return { by: "code", guests: view ? [view] : [], cards: [], phone: null };
  }
  const phone = q.value;
  const { guests, account } = await guestsByPhone(ctx, phone, now);

  // Cards already issued to this number here that no guest above carries (a walk-in who only ever topped up).
  const shown = new Set(guests.flatMap((g) => g.cards.map((c) => c.id)));
  const own = account ? (await repo.festival.cards.byUser(account.id, listingId)).filter((c) => !shown.has(c.id)) : [];
  const balances = await repo.festival.balances.listByCards(own.map((c) => c.id));
  const cards: OpsCardSummary[] = own.map((c) => ({ id: c.id, uid: c.uid, status: c.status, holderName: c.holderName, cash: balances.find((x) => x.cardId === c.id && x.purse === CASH_PURSE)?.balance ?? 0 }));
  return { by: "phone", guests, cards, phone };
}

/**
 * Give a member tag to a guest, or take it away, from their booking (no card needed): the box office
 * marking someone a VIP. The tag sits on the guest's phone number, so it follows them to their card,
 * to every stall and to online bookings. Only tags the organiser already uses.
 */
export async function setGuestTag(ctx: OpsContext, bookingId: string, input: z.infer<typeof OpsGuestTagSchema>, now = new Date()): Promise<OpsBookingView> {
  assertAnyOps(ctx, [...TAG_PERMISSIONS, "sell"]);
  const booking = await repo.bookings.byId(bookingId);
  if (!booking || booking.listingId !== ctx.listing.id) throw notFound("Booking not found for this event");
  const tag = tagKey(input.tag);
  if (!(await knownTags(ctx.host.id)).includes(tag)) throw badRequest("That tag doesn't exist. The organiser adds tags under Discounts.");
  const user = await repo.users.byId(booking.userId);
  const phone = phoneKey(booking.attendee?.phone) ?? (isSharedWalkIn(user) ? null : phoneKey(user?.phone));
  if (!phone) throw opsError("phone_required", "This booking has no mobile number. Add the guest's number first: a tag belongs to a person.");
  await repo.transaction(async () => {
    if (input.on) await repo.discounts.tags.add({ hostId: ctx.host.id, phone, tag, name: booking.attendee?.name || (isSharedWalkIn(user) ? null : user?.name ?? null) || null, createdAt: now.toISOString() }, ctx.user.id);
    else await repo.discounts.tags.remove(ctx.host.id, phone, tag);
    await writeOpsEvent({ ctx, now, boothId: null }, "member_tag", { bookingId: booking.id }, { code: booking.code, summary: `Member tag ${input.on ? "given" : "removed"}: ${tagLabel(tag)} · booking ${booking.code}` });
  });
  const view = await guestView(ctx, { bookingId: booking.id }, now);
  if (!view) throw notFound("Booking not found for this event");
  return view;
}
