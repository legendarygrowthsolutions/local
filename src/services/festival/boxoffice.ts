import "server-only";
import type { z } from "zod";
import { CASH_PURSE, type Booking, type OpsBookingView, type OpsCardSummary, type OpsFindGuestResult, type OpsFindGuestSchema, type OpsGuestTagSchema } from "@/contracts";
import { phoneKey, tagKey, tagLabel } from "@/lib/discounts/engine";
import { repo } from "@/repositories";
import { badRequest, notFound } from "../errors";
import { isSharedWalkIn } from "./config";
import { bookingCodeOf } from "./gate";
import { guestView } from "./guest";
import { ENTITLED } from "./lines";
import type { OpsContext } from "./ops-context";
import { assertAnyOps, LOOKUP_PERMISSIONS, opsError, TAG_PERMISSIONS } from "./state";
import { knownTags } from "./tags";
import { writeOpsEvent } from "./wallet";

/**
 * The box office: people walk up with a booking (they show the QR or say the code or their mobile
 * number) or with nothing (a walk-in). `findGuest` turns what they say into the guest: everything they
 * hold across all their bookings for the event, and their cards. Selling more is `sellAtCounter`,
 * adding money `topupCard`, and linking a card with everything on it `issueCard` / `loadCredits`.
 */

const CODE = /^LCL[A-Z0-9]{4,12}$/;

export async function findGuest(ctx: OpsContext, input: z.infer<typeof OpsFindGuestSchema>, now = new Date()): Promise<OpsFindGuestResult> {
  assertAnyOps(ctx, [...LOOKUP_PERMISSIONS, "sell"]);
  return searchGuests(ctx, input, now);
}

/** `findGuest` without its permission check, for callers that have made their own (an event stall finding whose add-on to use). */
export async function searchGuests(ctx: OpsContext, input: z.infer<typeof OpsFindGuestSchema>, now = new Date()): Promise<OpsFindGuestResult> {
  const listingId = ctx.listing.id;
  const code = bookingCodeOf(input.query);
  if (CODE.test(code)) {
    const booking = await repo.bookings.byCode(code);
    const view = booking && booking.listingId === listingId ? await guestView(ctx, { bookingId: booking.id }, now) : null;
    return { by: "code", guests: view ? [view] : [], cards: [], phone: null };
  }
  const phone = phoneKey(input.query);
  if (!phone) throw badRequest("Enter a booking code (LCL…) or a 10-digit mobile number");

  const guests: OpsBookingView[] = [];
  const seen = new Set<string>();
  const add = (v: OpsBookingView | null) => {
    if (!v || v.bookingIds.some((id) => seen.has(id)) || seen.has(v.id)) return;
    for (const id of [v.id, ...v.bookingIds]) seen.add(id);
    guests.push(v);
  };
  // Their own account: every confirmed booking they hold for the event, as one guest.
  const account = await repo.users.byPhone(phone);
  if (account && !isSharedWalkIn(account)) add(await guestView(ctx, { userId: account.id }, now));
  // Bookings made for them under another account: a counter sale without an account (the shared walk-in one), or a friend who booked with their number.
  // The search covers every event (it can't be limited to this one), so read on past the first page: a regular with many
  // bookings elsewhere must not hide the one made here.
  const typed: Booking[] = [];
  for (let offset = 0, total = 1; offset < total && offset < 1000; offset += 100) {
    const page = await repo.bookings.search({ q: phone, statuses: ENTITLED, offset, limit: 100 });
    total = page.total;
    typed.push(...page.items.filter((b) => b.listingId === listingId && phoneKey(b.attendee?.phone) === phone));
    if (!page.items.length) break;
  }
  for (const b of typed) add(await guestView(ctx, { bookingId: b.id }, now));

  // Cards already issued to this number here that no guest above carries (a walk-in who only ever topped up).
  const shown = new Set(guests.flatMap((g) => g.cards.map((c) => c.id)));
  const own = account && !isSharedWalkIn(account) ? (await repo.festival.cards.byUser(account.id, listingId)).filter((c) => !shown.has(c.id)) : [];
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
