import "server-only";
import type { Booking } from "@/contracts";
import { repo } from "@/repositories";
import { fromISO } from "@/lib/time";
import { buildCourtLine, buildTicketLines, courtItem } from "./booking-items";
import { assertCouponUsable } from "./coupons";
import { assertDiscountStillValid } from "./discounts";
import { ServiceError } from "./errors";
import { buildFestivalLines, isFestival } from "./festival";
import { canOperate } from "./organiser";

const SETTLED: Booking["status"][] = ["requested", "confirmed", "checked_in"];

const lineKey = (i: Booking["items"][number]) => `${i.ticketTypeId}|${i.sessionId}|${i.resourceId}|${i.startsAt}`;

/** The buyer gave up on this booking and has since paid for the same thing again. */
async function boughtAgain(b: Booking) {
  const wanted = new Set(b.items.map(lineKey));
  return (await repo.bookings.listByUser(b.userId)).some((x) => x.id !== b.id && SETTLED.includes(x.status) && x.createdAt > b.createdAt && x.items.some((i) => wanted.has(lineKey(i))));
}

/**
 * Whether a booking whose hold ran out before its payment arrived can still be given what was paid for: the same
 * checks a new hold goes through (stock, dates, limits, coupon), at the price already paid. Returns why not, or
 * null when it can. Call it in the transaction that confirms the booking, so the last seat can't go twice.
 */
export async function whyNotRevivable(b: Booking, now: Date): Promise<string | null> {
  if (b.status !== "expired") return `booking is ${b.status}`;
  if (await boughtAgain(b)) return "bought again since";
  try {
    if (b.couponCode) {
      const coupon = await repo.coupons.byCode(b.couponCode);
      if (coupon) await assertCouponUsable(b.userId, coupon, b.price.subtotal, { bookingId: b.id, now, cityId: b.cityId });
    }
    await assertDiscountStillValid(b.userId, b);

    const target = b.listingId ? await repo.listings.byId(b.listingId) : b.venueId ? await repo.venues.byId(b.venueId) : null;
    const host = target ? await repo.hosts.byId(target.hostId) : null;
    if (!target || target.status !== "live" || !host || !canOperate(host)) return "no longer on sale";

    if (b.venueId) {
      const court = courtItem(b);
      if (!court) return "no court on the booking";
      const from = fromISO(court.startsAt!);
      const to = fromISO(court.endsAt!);
      // A slot that ends at midnight ends on the next day.
      const endMins = to.ymd === from.ymd ? to.mins : to.mins + 24 * 60;
      await buildCourtLine((await repo.venues.byId(b.venueId))!, { resourceId: court.resourceId!, date: from.ymd, startMins: from.mins, endMins }, now);
      return null;
    }
    const listing = (await repo.listings.byId(b.listingId!))!;
    const tpl = (await repo.templates.byId(listing.templateId))!;
    const tickets = b.items.filter((i) => i.ticketTypeId).map((i) => ({ ticketTypeId: i.ticketTypeId!, qty: i.qty }));
    if (isFestival(listing)) await buildFestivalLines(listing, tpl, { tickets }, now, { channel: "online", userId: b.userId });
    else await buildTicketLines(listing, tpl, { sessionId: b.items.find((i) => i.sessionId)?.sessionId, tickets }, now);
    return null;
  } catch (e) {
    if (e instanceof ServiceError) return e.code;
    throw e;
  }
}
