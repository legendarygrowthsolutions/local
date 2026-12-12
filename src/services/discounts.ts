import "server-only";
import type { Booking, TicketDiscount } from "@/contracts";
import { bestDiscount, phoneKey } from "@/lib/discounts/engine";
import { repo } from "@/repositories";
import { conflict } from "./errors";

/**
 * Discounts given automatically on tickets booked online (rules in lib/discounts/engine).
 * An organiser's rule comes out of that organiser's payout; a platform rule is paid for by the
 * platform, like a coupon.
 */

/** The one rule discount this buyer gets on an order of `subtotal` rupees, or null. */
export async function ticketDiscount(userId: string, order: { hostId: string; targetId: string; subtotal: number; bookingId?: string }): Promise<TicketDiscount | null> {
  if (order.subtotal <= 0) return null;
  const rules = (await repo.discounts.rules.forSale(order.hostId)).filter((r) => r.target === "tickets");
  if (!rules.length) return null;
  const user = rules.some((r) => r.audience === "tag") ? await repo.users.byId(userId) : null;
  const phone = phoneKey(user?.phone);
  const tags = phone ? await repo.discounts.tags.forPhone(phone, order.hostId) : { host: [], platform: [] };
  const firstTime = rules.some((r) => r.audience === "first_time") ? !(await repo.bookings.hasSettledBooking(userId, order.bookingId)) : false;
  const best = bestDiscount(rules, order.subtotal, { target: "tickets", listingId: order.targetId, hostId: order.hostId, hostTags: tags.host, platformTags: tags.platform, firstTime });
  if (!best) return null;
  return { ...best, fundedBy: rules.find((r) => r.id === best.ruleId)!.hostId === null ? "platform" : "host" };
}

/** The organiser of whatever a booking is for. */
export async function bookingHostId(b: Pick<Booking, "listingId" | "venueId">): Promise<string | null> {
  if (b.listingId) return (await repo.listings.byId(b.listingId))?.hostId ?? null;
  return b.venueId ? (await repo.venues.byId(b.venueId))?.hostId ?? null : null;
}

/** Throw unless a first-time discount on this hold is still deserved: another booking may have been paid for since. */
export async function assertDiscountStillValid(userId: string, b: Pick<Booking, "id" | "price">): Promise<void> {
  if (b.price.discountRule?.audience !== "first_time") return;
  if (await repo.bookings.hasSettledBooking(userId, b.id))
    throw conflict(`${b.price.discountRule.name} is only for your first booking, and you have made one since. Go back and pick your tickets again to see the new total.`, "discount_first_only");
}
