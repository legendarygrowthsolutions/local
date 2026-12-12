import { describe, expect, it } from "vitest";
import type { HoldRequest } from "@/contracts";
import type { DiscountRule } from "@/lib/discounts/engine";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { applyCoupon, holdBooking, payBooking } from "./bookings";
import { ServiceError } from "./errors";

setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}
const at = "2026-12-01T00:00:00.000Z";
const rule = (patch: Partial<DiscountRule>) =>
  repo.discounts.rules.insert({ id: newId("dr"), hostId: null, listingId: null, name: "Rule", active: true, target: "tickets", boothIds: null, kind: "pct", value: 10, maxDiscount: null, audience: "everyone", tag: null, createdAt: at, ...patch }, null);
const hold = (userId: string, listingId: string, ticketTypeId: string, qty: number, extra: Partial<HoldRequest> = {}) =>
  holdBooking(userId, { kind: "listing", targetId: listingId, tickets: [{ ticketTypeId, qty }], attendee: attendee(), ...extra });
const paid = (userId: string, id: string) => payBooking(userId, id, { method: "upi", outcome: "success" });
const clear = async (hostId: string | null) => {
  for (const r of await repo.discounts.rules.listByHost(hostId)) await repo.discounts.rules.remove(r.id);
};

describe("automatic discounts on tickets booked online", () => {
  it("an organiser's rule for a member tag applies without a code, only to that organiser's members", async () => {
    const { listing, tickets } = await makeListing({ tickets: [{ price: 1000 }] });
    const other = await makeListing({ tickets: [{ price: 1000 }] });
    const prime = await rule({ hostId: listing.hostId, name: "Prime members", audience: "tag", tag: "prime member", value: 20, maxDiscount: 300 });
    const member = await makeUser();
    const stranger = await makeUser();
    await repo.discounts.tags.add({ hostId: listing.hostId, phone: member.phone, tag: "prime member", name: null, createdAt: at }, null);
    // The same words from another organiser, or from the platform, are a different tag.
    await repo.discounts.tags.add({ hostId: "h_other", phone: stranger.phone, tag: "prime member", name: null, createdAt: at }, null);
    await repo.discounts.tags.add({ hostId: null, phone: stranger.phone, tag: "prime member", name: null, createdAt: at }, null);

    const b = await hold(member.id, listing.id, tickets[0].id, 2);
    expect(b.couponCode).toBeNull();
    expect(b.price).toMatchObject({ subtotal: 2000, discount: 300, discountRule: { ruleId: prime.id, name: "Prime members", audience: "tag", amount: 300, fundedBy: "host" } });
    // The fee is charged on what is left to pay.
    expect(b.price.total).toBeLessThan((await hold(stranger.id, listing.id, tickets[0].id, 2)).price.total);
    expect((await hold(stranger.id, listing.id, tickets[0].id, 2)).price).toMatchObject({ discount: 0 });
    expect((await hold(stranger.id, listing.id, tickets[0].id, 2)).price.discountRule).toBeUndefined();
    // Another organiser's listing: the member gets nothing there. One event only: nothing on the organiser's other events.
    if (other.listing.hostId !== listing.hostId) expect((await hold(member.id, other.listing.id, other.tickets[0].id, 1)).price.discount).toBe(0);
    await clear(listing.hostId);
  });

  it("coupon or rule, whichever takes more off, never both; removing the coupon brings the rule back", async () => {
    const { listing, tickets } = await makeListing({ tickets: [{ price: 1000 }] });
    await rule({ hostId: listing.hostId, listingId: listing.id, name: "Early bird", kind: "flat", value: 150 });
    const u = await makeUser();
    const b = await hold(u.id, listing.id, tickets[0].id, 3);
    expect(b).toMatchObject({ couponCode: null, price: { subtotal: 3000, discount: 150, discountRule: { name: "Early bird", fundedBy: "host" } } });

    // LOCAL10 takes ₹200 off here (10%, capped): more than the rule, so it replaces it.
    const withCoupon = (await applyCoupon(u.id, b.id, "LOCAL10"))!;
    expect(withCoupon).toMatchObject({ couponCode: "LOCAL10", price: { discount: 200 } });
    expect(withCoupon.price.discountRule).toBeUndefined();
    // FIRST100 takes ₹100: less than the rule, so it is refused and nothing changes.
    expect(await err(applyCoupon(u.id, b.id, "FIRST100"))).toMatchObject({ status: 400, code: "coupon_smaller" });
    expect((await repo.bookings.byId(b.id))!).toMatchObject({ couponCode: "LOCAL10", price: { discount: 200 } });
    const back = (await applyCoupon(u.id, b.id, null))!;
    expect(back).toMatchObject({ couponCode: null, price: { discount: 150, discountRule: { name: "Early bird" } } });

    // Given at hold time: the smaller coupon is left unused.
    const again = await hold(u.id, listing.id, tickets[0].id, 3, { couponCode: "FIRST100" });
    expect(again).toMatchObject({ couponCode: null, price: { discount: 150, discountRule: { name: "Early bird" } } });
    await clear(listing.hostId);
  });

  it("a platform rule for first-time customers: any listing, once, paid for by the platform, and re-checked at payment", async () => {
    const a = await makeListing({ tickets: [{ price: 400 }] });
    const b = await makeListing({ tickets: [{ price: 400 }] });
    const welcome = await rule({ name: "Welcome offer", audience: "first_time", kind: "flat", value: 100 });
    const u = await makeUser();
    const first = await hold(u.id, a.listing.id, a.tickets[0].id, 1);
    expect(first.price).toMatchObject({ subtotal: 400, discount: 100, discountRule: { ruleId: welcome.id, audience: "first_time", fundedBy: "platform" } });
    // A second hold while the first is unpaid also shows it...
    const second = await hold(u.id, b.listing.id, b.tickets[0].id, 1);
    expect(second.price).toMatchObject({ discount: 100 });
    // ...but only one of them can be paid for with it.
    expect((await paid(u.id, first.id)).outcome).toBe("success");
    expect(await err(paid(u.id, second.id))).toMatchObject({ status: 409, code: "discount_first_only" });
    expect((await repo.bookings.byId(second.id))!.status).toBe("held");
    // From then on the buyer is no longer first-time.
    const third = await hold(u.id, b.listing.id, b.tickets[0].id, 1);
    expect(third.price).toMatchObject({ discount: 0 });
    expect(third.price.discountRule).toBeUndefined();
    await clear(null);
  });

  it("a discount that covers the whole order confirms it with nothing to pay", async () => {
    const { listing, tickets } = await makeListing({ tickets: [{ price: 250 }] });
    await rule({ hostId: listing.hostId, listingId: listing.id, name: "Crew", audience: "tag", tag: "crew", value: 100 });
    const u = await makeUser();
    await repo.discounts.tags.add({ hostId: listing.hostId, phone: u.phone, tag: "crew", name: null, createdAt: at }, null);
    const b = await hold(u.id, listing.id, tickets[0].id, 1);
    expect(b).toMatchObject({ status: "confirmed", price: { subtotal: 250, discount: 250, total: 0, discountRule: { name: "Crew" } } });
    await clear(listing.hostId);
  });
});
