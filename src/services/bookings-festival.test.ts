import { beforeAll, describe, expect, it, vi } from "vitest";
import type { HoldRequest, User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { cartByDay, daysLabel, festivalCart, festivalPick, groupByDay } from "@/features/booking/festival-format";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { cancelBooking, cancelQuote, getMyBooking, holdBooking, listMyBookings, payAtVenue, payBooking, rescheduleMyBooking, rescheduleQuote } from "./bookings";
import { getListingDetailById } from "./discover";
import { ServiceError } from "./errors";
import { heldEntry } from "./festival";
import { resolveHostContext } from "./host";
import { cancelByHost, createHostBooking, extendBooking, hostBookingDetail, markNoShow, rescheduleByHost } from "./host-ops";
import { updateHostSettings } from "./host-settings";
import { loadInventory } from "./inventory";

// Two weeks before the event (23-26 Dec 2026, 16:00-23:00 IST).
const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const L = D.listingId;
const T = D.tickets;
const [S1, S2, S3, S4] = D.sessionIds;
const pick = (...p: [string, number][]) => p.map(([ticketTypeId, qty]) => ({ ticketTypeId, qty }));
const order = (tickets: { ticketTypeId: string; qty: number }[], extra: Partial<HoldRequest> = {}): HoldRequest => ({ kind: "listing", targetId: L, tickets, attendee: attendee("Riya"), ...extra });

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

/** Hold and pay through the test gateway: a confirmed online booking. */
async function buy(userId: string, tickets: { ticketTypeId: string; qty: number }[]) {
  const held = await holdBooking(userId, order(tickets), NOW);
  const r = await payBooking(userId, held.id, { method: "upi", outcome: "success" }, NOW);
  expect(r.outcome).toBe("success");
  return r.booking;
}

beforeAll(async () => {
  await seedFestivalDemo(rootDb());
});

describe("holding a multi-day event", () => {
  it("Day 1 entry + Movie Night = ₹350, each line on its own day, with the usual fees and hold timer", async () => {
    const u = await makeUser();
    // A session id from the old single-date flow is ignored.
    const b = await holdBooking(u.id, order(pick([T.entry[0], 1], [T.movie[0], 1]), { sessionId: S3 }), NOW);
    expect(b).toMatchObject({ status: "held", listingId: L, kind: "listing", startsAt: "2026-12-23T16:00:00+05:30", endsAt: "2026-12-23T23:00:00+05:30" });
    expect(b.items.map((i) => [i.label, i.sessionId, i.qty, i.unitPrice])).toEqual([
      ["Entry · Day 1", S1, 1, 100],
      ["Movie Night · Day 1", S1, 1, 250],
    ]);
    // tpl_ticket_multi: 3.75% fee + 18% GST on the fee, on the existing pricing path.
    expect(b.price).toEqual({ subtotal: 350, discount: 0, convenienceFee: 13.13, gstOnFee: 2.36, total: 365.49 });
    expect(new Date(b.holdExpiresAt!).getTime()).toBe(NOW.getTime() + 10 * 60_000);
    // Nothing is granted until it's paid for.
    expect(await repo.festival.entitlements.byBooking(b.id)).toEqual([]);
  });

  it("Riya: two days of entry + DJ on day 1 + Movie on day 4 = ₹600", async () => {
    const u = await makeUser();
    const b = await holdBooking(u.id, order(pick([T.entry[0], 1], [T.entry[3], 1], [T.dj[0], 1], [T.movie[3], 1])), NOW);
    expect(b.price.subtotal).toBe(600);
    expect([b.startsAt, b.endsAt]).toEqual(["2026-12-23T16:00:00+05:30", "2026-12-26T23:00:00+05:30"]);
    expect(b.items.map((i) => i.sessionId)).toEqual([S1, S4, S1, S4]);
  });

  it("rejects an add-on without that day's entry, a counter-only item, and pass tier 2 while tier 1 has stock", async () => {
    const u = await makeUser();
    expect(await err(holdBooking(u.id, order(pick([T.movie[0], 1])), NOW))).toMatchObject({ status: 400, message: expect.stringContaining("needs entry for Day 1") });
    expect(await err(holdBooking(u.id, order(pick([T.entry[1], 1], [T.movie[0], 1])), NOW))).toMatchObject({ status: 400 });
    // As many entries (or passes) as there are of an add-on.
    expect(await err(holdBooking(u.id, order(pick([T.entry[0], 1], [T.dj[0], 2])), NOW))).toMatchObject({ status: 400, message: expect.stringContaining("add 1 more for Day 1") });
    expect(await err(holdBooking(u.id, order(pick([T.passTier1, 1], [T.entry[0], 1], [T.dj[0], 3])), NOW))).toMatchObject({ status: 400 });
    expect(await err(holdBooking(u.id, order(pick([T.entry[0], 1], [T.kart[0], 1])), NOW))).toMatchObject({ status: 400, message: expect.stringContaining("only sold at the venue") });
    expect(await err(holdBooking(u.id, order(pick([T.passTier2, 1])), NOW))).toMatchObject({ status: 409, code: "pass_tier_unavailable" });
    expect(await err(holdBooking(u.id, order([]), NOW))).toMatchObject({ status: 400 });
    expect(await repo.bookings.countLiveHolds(u.id)).toBe(0);
  });

  it("an add-on alone is fine once the account holds that day's entry", async () => {
    const u = await makeUser();
    await buy(u.id, pick([T.entry[1], 2]));
    expect(await heldEntry(L, u.id)).toEqual({ pass: false, entryDays: [S2], counts: { passes: 0, entries: { [S2]: 2 }, addons: {} } });
    const b = await holdBooking(u.id, order(pick([T.dj[1], 2])), NOW);
    expect(b.price.subtotal).toBe(300);
    // Still only for the day they hold.
    expect(await err(holdBooking(u.id, order(pick([T.dj[2], 1])), NOW))).toMatchObject({ status: 400 });
  });

  it("a listing that isn't a festival holds exactly as before", async () => {
    const u = await makeUser();
    const { listing, sessions, tickets } = await makeListing({ listing: { templateId: "tpl_ticket_multi" }, sessionDays: [3, 4], tickets: [{ price: 400, qty: 10 }] });
    const b = await holdBooking(u.id, { kind: "listing", targetId: listing.id, sessionId: sessions[1].id, tickets: pick([tickets[0].id, 2]), attendee: attendee() });
    expect(b).toMatchObject({ status: "held", startsAt: sessions[1].startsAt, endsAt: sessions[1].endsAt });
    expect(b.items).toEqual([{ ticketTypeId: tickets[0].id, sessionId: sessions[1].id, resourceId: null, startsAt: sessions[1].startsAt, endsAt: sessions[1].endsAt, label: "Ticket 1", qty: 2, unitPrice: 400 }]);
    expect(b.price.subtotal).toBe(800);
    const paid = (await payBooking(u.id, b.id, { method: "upi", outcome: "success" })).booking;
    expect(await repo.festival.entitlements.byBooking(paid.id)).toEqual([]);
    const view = await getMyBooking(u.id, paid.id);
    expect("festival" in view).toBe(false);
    expect(view.reschedule.allowed).toBe(true);
  });

  it("free festival orders are confirmed on the spot, more than once, and get their entitlements", async () => {
    const u = await makeUser();
    const { listing, sessions } = await makeListing({ listing: { templateId: "tpl_ticket_multi", festival: { enabled: true, wallet: { enabled: false, cardFee: 0, minTopup: 0, maxTopup: 10_000, maxBalance: 50_000, leftover: "forfeit" } } }, sessionDays: [3, 4], tickets: [] });
    const entry = (i: number) => ({ id: `${listing.id}_e${i}`, listingId: listing.id, sessionId: sessions[i].id, name: "Entry", description: "", price: 0, qty: 50, sold: 0, perOrderMax: 6, isPass: false, kind: "entry" as const, itemKey: "entry", counterPrice: null, channel: "both" as const, includes: null });
    await repo.listings.replaceTicketTypes(listing.id, [entry(0), entry(1)]);
    const req = (i: number): HoldRequest => ({ kind: "listing", targetId: listing.id, tickets: pick([`${listing.id}_e${i}`, 1]), attendee: attendee() });
    const a = await holdBooking(u.id, req(0));
    expect(a.status).toBe("confirmed");
    expect((await repo.festival.entitlements.byBooking(a.id)).map((e) => [e.kind, e.sessionId, e.qty])).toEqual([["entry", sessions[0].id, 1]]);
    // The one-free-place-per-date check is for single-date listings; it must not stop a second day (or a friend's ticket).
    expect((await holdBooking(u.id, req(1))).status).toBe("confirmed");
    expect((await holdBooking(u.id, req(0))).status).toBe("confirmed");
  });
});

describe("after payment", () => {
  it("confirming creates the entitlements: day entry, add-ons, and a pass's every day + credits", async () => {
    const u = await makeUser();
    const b = await buy(u.id, pick([T.entry[0], 2], [T.movie[0], 1]));
    expect(b.status).toBe("confirmed");
    expect((await repo.festival.entitlements.byBooking(b.id)).map((e) => [e.kind, e.itemKey, e.sessionId, e.qty, e.used, e.source])).toEqual([
      ["entry", "entry", S1, 2, 0, "ticket"],
      ["addon", "movie-night", S1, 1, 0, "ticket"],
    ]);

    const p = await makeUser();
    const pass = await buy(p.id, pick([T.passTier1, 1]));
    const ents = await repo.festival.entitlements.byBooking(pass.id);
    expect(ents.filter((e) => e.kind === "entry").map((e) => e.sessionId).sort()).toEqual([S1, S2, S3, S4]);
    expect(ents.filter((e) => e.kind === "addon").map((e) => [e.itemKey, e.sessionId, e.qty]).sort()).toEqual([["go-karting", null, 1], ["movie-night", null, 1]]);
    // With a pass in hand, add-ons can be bought for any day without buying entry.
    expect((await holdBooking(p.id, order(pick([T.dj[3], 1])), NOW)).price.subtotal).toBe(300);
  });

  it("pay at venue confirms with the amount due and grants entitlements", async () => {
    const u = await makeUser();
    await updateHostSettings(await hostCtx(), { payAtVenue: { enabled: true } });
    const held = await holdBooking(u.id, order(pick([T.entry[2], 1])), NOW);
    await payAtVenue(u.id, held.id, NOW);
    expect((await repo.bookings.byId(held.id))!).toMatchObject({ status: "confirmed", amountDue: 100 });
    expect((await repo.festival.entitlements.byBooking(held.id)).map((e) => [e.kind, e.sessionId])).toEqual([["entry", S3]]);
  });
});

describe("flows that assume one date", () => {
  it("guests can't reschedule a festival booking, pass-only included", async () => {
    const u = await makeUser();
    const day = await buy(u.id, pick([T.entry[0], 1]));
    expect(await rescheduleQuote(day, NOW)).toMatchObject({ allowed: false, reason: "Tickets for this event are for fixed days", mode: null });
    expect(await err(rescheduleMyBooking(u.id, day.id, { sessionId: S2 }, NOW))).toMatchObject({ status: 409, code: "reschedule_not_allowed", message: "Tickets for this event are for fixed days" });
    const p = await makeUser();
    const pass = await buy(p.id, pick([T.passTier1, 1]));
    expect((await rescheduleQuote(pass, NOW)).allowed).toBe(false);
    expect(await err(rescheduleMyBooking(p.id, pass.id, { sessionId: S2 }, NOW))).toMatchObject({ status: 409, message: "Tickets for this event are for fixed days" });
  });

  it("cancel follows the template policy from the EARLIEST day, and takes the entitlements back", async () => {
    const u = await makeUser();
    const b = await buy(u.id, pick([T.entry[3], 1], [T.entry[0], 1], [T.dj[0], 1]));
    expect(b.price.subtotal).toBe(350);
    // 72 h before Day 1 (23 Dec 16:00): fine two weeks out, closed two days out even though Day 4 is far enough.
    expect(await cancelQuote(b, NOW)).toMatchObject({ allowed: true, refundAmount: 350, refundPct: 100 });
    expect(await cancelQuote(b, new Date("2026-12-21T12:00:00+05:30"))).toMatchObject({ allowed: false, reason: "Cancellations close 72 h before the start" });
    expect(await cancelQuote(b, new Date("2026-12-24T12:00:00+05:30"))).toMatchObject({ allowed: false, reason: "This event has already started" });

    const r = await cancelBooking(u.id, b.id, NOW);
    expect(r).toMatchObject({ refundAmount: 350, booking: { status: "refunded" } });
    expect(await repo.festival.entitlements.byBooking(b.id)).toEqual([]);
    expect(await heldEntry(L, u.id)).toEqual({ pass: false, entryDays: [] });
    // The seats are back on sale.
    const inv = (await loadInventory([(await repo.listings.byId(L))!], NOW)).get(L)!;
    expect(inv.tickets.find((t) => t.id === T.dj[0])!.remaining).toBe(500 - (await soldOf(T.dj[0])));
  });

  it("cancel is refused once anything was used (an admit), for the guest and for the host", async () => {
    const u = await makeUser();
    const b = await buy(u.id, pick([T.entry[0], 2], [T.entry[1], 2]));
    const [day1] = await repo.festival.entitlements.byBooking(b.id);
    expect(await repo.festival.entitlements.consume(day1.id, 1)).toBe(true);
    const refused = { allowed: false, refundAmount: 0, reason: "Part of this booking has already been used, so it can't be cancelled" };
    expect(await cancelQuote(b, NOW)).toMatchObject(refused);
    expect(await err(cancelBooking(u.id, b.id, NOW))).toMatchObject({ status: 409, code: "cancel_not_allowed", message: refused.reason });
    expect((await repo.bookings.byId(b.id))!.status).toBe("confirmed");
    expect((await repo.festival.entitlements.byBooking(b.id)).map((e) => [e.qty, e.used])).toEqual([[2, 1], [2, 0]]);

    const owner = await hostCtx();
    expect(await err(cancelByHost(owner, b.id, { refundPct: 100 }, NOW))).toMatchObject({ status: 409, message: refused.reason });
    expect((await hostBookingDetail(owner, b.id, NOW)).can).toMatchObject({ cancel: false, reschedule: false, extend: false, noShow: false });
  });
});

/** Units of a ticket type held or sold by live bookings. */
async function soldOf(ticketTypeId: string) {
  return (await repo.bookings.activeQuantities([L])).byTicket.get(ticketTypeId) ?? 0;
}

async function hostCtx() {
  return (await resolveHostContext((await repo.users.byId(D.ownerUserId)) as User))!;
}

describe("the host console", () => {
  it("records a festival booking at counter prices, ignoring per-order limits, with entitlements", async () => {
    const owner = await hostCtx();
    const b = await createHostBooking(owner, { items: { kind: "listing", listingId: L, sessionId: S1, tickets: pick([T.entry[0], 12], [T.kart[0], 2]) }, customer: { name: "Group Lead", phone: "9822222222" }, paymentMethod: "cash", notify: false }, NOW);
    // Entry is ₹150 at the counter; Go-Karting is counter-only (₹200).
    expect(b).toMatchObject({ status: "confirmed", source: "host", price: { subtotal: 12 * 150 + 2 * 200, total: 2200 } });
    expect(b.items.map((i) => [i.label, i.sessionId, i.qty, i.unitPrice])).toEqual([["Entry · Day 1", S1, 12, 150], ["Go-Karting ride · Day 1", S1, 2, 200]]);
    expect((await repo.festival.entitlements.byBooking(b.id)).map((e) => [e.kind, e.itemKey, e.qty])).toEqual([["entry", "entry", 12], ["addon", "go-karting", 2]]);
    // An add-on still needs entry, and online-only rules don't leak in.
    expect(await err(createHostBooking(owner, { items: { kind: "listing", listingId: L, tickets: pick([T.movie[1], 1]) }, customer: { name: "No Entry", phone: "9000000001" }, paymentMethod: "cash", notify: false }, NOW))).toMatchObject({ status: 400 });
  });

  it("can't move or extend a festival booking, marks a no-show only after the last day, and revokes on cancel", async () => {
    const owner = await hostCtx();
    const u = await makeUser();
    const b = await buy(u.id, pick([T.entry[0], 1], [T.entry[3], 1]));
    expect(await err(rescheduleByHost(owner, b.id, { to: { sessionId: S2 }, notify: false } as never, NOW))).toMatchObject({ status: 409, message: "Tickets for this event are for fixed days" });
    expect(await err(extendBooking(owner, b.id, { endMins: 23 * 60 + 30, notify: false } as never, NOW))).toMatchObject({ status: 400 });
    // Day 1 has started, Day 4 hasn't: not a no-show yet.
    expect(await err(markNoShow(owner, b.id, new Date("2026-12-24T10:00:00+05:30")))).toMatchObject({ status: 400, message: expect.stringContaining("last day") });
    const r = await cancelByHost(owner, b.id, { notify: false }, NOW);
    expect(["cancelled", "refunded"]).toContain(r.booking.status);
    expect(await repo.festival.entitlements.byBooking(b.id)).toEqual([]);

    const late = await buy((await makeUser()).id, pick([T.entry[0], 1]));
    const after = new Date("2026-12-27T10:00:00+05:30");
    expect((await hostBookingDetail(owner, late.id, after)).can.noShow).toBe(true);
    expect((await markNoShow(owner, late.id, after)).booking.status).toBe("no_show");
  });
});

describe("what the guest sees", () => {
  it("the listing starts from the lowest ENTRY price, not the cheapest add-on or a counter price", async () => {
    const l = (await repo.listings.byId(L))!;
    // Make an add-on cheaper than entry: it still isn't the headline.
    await repo.listings.updateTicketType(T.dj[0], { price: 40 });
    const d = await getListingDetailById(L, { now: NOW });
    expect(d.card).toMatchObject({ priceFrom: 100, priceLabel: "₹100" });
    await repo.listings.updateTicketType(T.entry[3], { price: 80 });
    expect((await getListingDetailById(L, { now: NOW })).card).toMatchObject({ priceFrom: 80, priceLabel: "₹80 onwards" });
    await repo.listings.updateTicketType(T.dj[0], { price: 150 });
    await repo.listings.updateTicketType(T.entry[3], { price: 100 });
    expect(l.festival?.enabled).toBe(true);
  });

  it("my booking groups the lines by day with a date range and per-day status from entitlements", async () => {
    const u = await makeUser();
    const b = await buy(u.id, pick([T.entry[0], 2], [T.entry[3], 2], [T.dj[0], 1], [T.movie[3], 2]));
    const ents = await repo.festival.entitlements.byBooking(b.id);
    await repo.festival.entitlements.consume(ents.find((e) => e.kind === "entry" && e.sessionId === S1)!.id, 2);
    const movie = ents.find((e) => e.itemKey === "movie-night")!;
    await repo.festival.entitlements.consume(movie.id, 1);
    await repo.festival.redemptions.insert({ id: "rd_test_1", entitlementId: movie.id, bookingId: b.id, listingId: L, kind: "load_card", qty: 1, boothId: null, operatorId: D.ownerUserId, cardId: null, day: "2026-12-23", requestId: "req_test_1", createdAt: NOW.toISOString() });

    const v = await getMyBooking(u.id, b.id, NOW);
    expect(v.festival).toMatchObject({ dateLabel: "23, 26 Dec", dayCount: 2, firstYmd: "2026-12-23", lastYmd: "2026-12-26", pass: false });
    expect(v.festival!.days.map((d) => [d.label, d.ymd, d.lines.map((l) => `${l.qty} × ${l.name}`)])).toEqual([
      ["Day 1", "2026-12-23", ["2 × Entry", "1 × DJ on Track"]],
      ["Day 4", "2026-12-26", ["2 × Entry", "2 × Movie Night"]],
    ]);
    expect(v.festival!.days[0].uses).toEqual([
      { kind: "entry", itemKey: "entry", label: "Entry", fromPass: false, qty: 2, used: 2, onCard: 0, left: 0 },
      { kind: "addon", itemKey: "dj", label: "DJ on Track", fromPass: false, qty: 1, used: 0, onCard: 0, left: 1 },
    ]);
    expect(v.festival!.days[1].uses![1]).toMatchObject({ itemKey: "movie-night", qty: 2, used: 0, onCard: 1, left: 1 });
    expect(v.reschedule).toMatchObject({ allowed: false, reason: "Tickets for this event are for fixed days" });
    expect(v.cancel.allowed).toBe(false);

    // The list carries the grouping (for the date range) without loading usage.
    const mine = await listMyBookings(u.id, NOW);
    const row = mine.upcoming.find((x) => x.id === b.id)!;
    expect(row.festival).toMatchObject({ dateLabel: "23, 26 Dec" });
    expect(row.festival!.days.every((d) => d.uses === null)).toBe(true);
  });

  it("a pass booking covers every day, with its credits usable on any day", async () => {
    const u = await makeUser();
    const b = await buy(u.id, pick([T.passTier1, 2], [T.dj[1], 1]));
    const v = await getMyBooking(u.id, b.id, NOW);
    expect(v.festival).toMatchObject({ dateLabel: "23–26 Dec", dayCount: 4, pass: true });
    expect(v.festival!.days.map((d) => [d.label, d.lines.map((l) => l.name), d.uses!.map((x) => `${x.label}:${x.qty}${x.fromPass ? ":pass" : ""}`)])).toEqual([
      ["Day 1", [], ["Entry:2:pass"]],
      ["Day 2", ["DJ on Track"], ["Entry:2:pass", "DJ on Track:1"]],
      ["Day 3", [], ["Entry:2:pass"]],
      ["Day 4", [], ["Entry:2:pass"]],
      ["All days", ["Season Pass (first 100)"], ["Go-Karting ride:2:pass", "Movie Night:2:pass"]],
    ]);
  });
});

describe("the picker's order is the server's order", () => {
  const draft = (tickets: Record<string, number> = {}, days: string[] = []) => ({ days, tickets });
  const cartFor = async (d: ReturnType<typeof draft>, userId?: string) => {
    const detail = await getListingDetailById(L, { now: NOW });
    const held = userId ? await heldEntry(L, userId) : undefined;
    const p = festivalPick(detail.ticketTypes, detail.sessions, d, held, NOW);
    return { detail, p, cart: festivalCart(detail.ticketTypes, detail.sessions, p, { now: NOW, maxPerType: detail.template.rules.maxPerOrder, held }) };
  };

  it("day entry and add-ons are the quantities picked; the total equals the hold", async () => {
    const u = await makeUser();
    const { detail, p, cart } = await cartFor(draft({ [T.entry[0]]: 2, [T.entry[3]]: 2, [T.dj[0]]: 1, [T.movie[3]]: 2, [T.kart[0]]: 1 }));
    // Go-karting is sold only at the venue: never ordered online.
    expect(p.selection).toEqual(pick([T.entry[0], 2], [T.entry[3], 2], [T.dj[0], 1], [T.movie[3], 2]));
    expect(p.days.filter((d) => d.selected).map((d) => d.session.id)).toEqual([S1, S4]);
    expect(cart).toMatchObject({ ok: true, total: 2 * 100 + 2 * 100 + 150 + 500 });
    expect(cartByDay(cart, detail.sessions).map((g) => [g.label, g.lines.map((l) => [l.name, l.qty, l.amount])])).toEqual([
      ["Day 1", [["Entry", 2, 200], ["DJ on Track", 1, 150]]],
      ["Day 4", [["Entry", 2, 200], ["Movie Night", 2, 500]]],
    ]);
    const b = await holdBooking(u.id, order(p.selection), NOW);
    expect(b.price.subtotal).toBe(cart.total);
    expect(b.items.map((i) => [i.ticketTypeId, i.qty])).toEqual(cart.lines.map((l) => [l.ticketTypeId, l.qty]));
  });

  it("pass holders are never charged day entry; others buy it as day tickets", async () => {
    const u = await makeUser();
    // 2 passes and 1 day ticket for Day 2: add-ons for anyone.
    const a = await cartFor(draft({ [T.passTier1]: 2, [T.entry[1]]: 1, [T.dj[1]]: 3 }));
    expect(a.p).toMatchObject({ people: 3, passQty: 2 });
    expect(a.p.selection).toEqual(pick([T.entry[1], 1], [T.dj[1], 3], [T.passTier1, 2]));
    expect(a.cart).toMatchObject({ ok: true, total: 100 + 450 + 1000 });
    expect((await holdBooking(u.id, order(a.p.selection), NOW)).price.subtotal).toBe(1550);
    // Everyone has a pass: no entry line at all.
    const all = await cartFor(draft({ [T.passTier1]: 2, [T.movie[0]]: 1 }));
    expect(all.p).toMatchObject({ people: 2, passQty: 2 });
    expect(all.p.selection).toEqual(pick([T.movie[0], 1], [T.passTier1, 2]));
    expect(all.cart).toMatchObject({ ok: true, total: 250 + 1000 });
    // Tier 2 isn't on sale while tier 1 has stock, so a stale quantity for it is ignored.
    expect((await cartFor(draft({ [T.passTier2]: 1, [T.entry[0]]: 1 }))).p.selection).toEqual(pick([T.entry[0], 1]));
  });

  it("held entry covers as many of an add-on as there are entries, counting ones bought before", async () => {
    const u = await makeUser();
    await buy(u.id, pick([T.entry[1], 2]));
    expect(await err(holdBooking(u.id, order(pick([T.dj[1], 3])), NOW))).toMatchObject({ status: 400, message: expect.stringContaining("add 1 more for Day 2") });
    await buy(u.id, pick([T.dj[1], 1]));
    expect((await heldEntry(L, u.id)).counts).toEqual({ passes: 0, entries: { [S2]: 2 }, addons: { [T.dj[1]]: 1 } });
    expect(await err(holdBooking(u.id, order(pick([T.dj[1], 2])), NOW))).toMatchObject({ status: 400 });
    // A different add-on has its own count, and new entry makes room.
    await buy(u.id, pick([T.dj[1], 2], [T.movie[1], 2], [T.entry[1], 1]));
    // A held pass is one person a day.
    const p = await makeUser();
    await buy(p.id, pick([T.passTier1, 1]));
    expect(await err(holdBooking(p.id, order(pick([T.dj[1], 2])), NOW))).toMatchObject({ status: 400 });
    expect((await holdBooking(p.id, order(pick([T.dj[1], 1])), NOW)).price.subtotal).toBe(150);
  });

  it("someone who already holds entry buys add-ons only for that day", async () => {
    const u = await makeUser();
    await buy(u.id, pick([T.entry[0], 2]));
    const { p, cart } = await cartFor(draft({ [T.movie[0]]: 2, [T.entry[1]]: 2 }, [S1]), u.id);
    expect(p.days.map((d) => [d.session.id, d.held, d.entryQty]).slice(0, 2)).toEqual([[S1, true, 0], [S2, false, 2]]);
    expect(p.selection).toEqual(pick([T.entry[1], 2], [T.movie[0], 2]));
    expect(cart).toMatchObject({ ok: true, total: 200 + 500 });
    expect((await holdBooking(u.id, order(p.selection), NOW)).price.subtotal).toBe(700);
  });

  it("flags problems on the offending line and lists counter-only add-ons as not buyable", async () => {
    const { p, cart } = await cartFor(draft({ [T.entry[0]]: 9 }));
    expect(cart.ok).toBe(false);
    expect(cart.issues[0]).toMatchObject({ code: "per_order_max", ticketTypeId: T.entry[0] });
    expect(p.days[0].addons.map((a) => [a.ticket.itemKey, a.available, a.reason])).toEqual([["dj", true, null], ["movie-night", true, null], ["go-karting", false, "wrong_channel"]]);
    // A day that has ended can't be picked.
    const detail = await getListingDetailById(L, { now: NOW });
    const later = festivalPick(detail.ticketTypes, detail.sessions, draft({ [T.entry[0]]: 1, [T.entry[1]]: 1 }), undefined, new Date("2026-12-24T12:00:00+05:30"));
    expect(later.days.map((d) => [d.selectable, d.reason, d.selected]).slice(0, 2)).toEqual([[false, "Ended", false], [true, null, true]]);
    expect(later.selection).toEqual(pick([T.entry[1], 1]));
  });

  it("labels the days a booking covers", () => {
    expect(daysLabel(["2026-12-23"])).toBe("Wed, 23 Dec");
    expect(daysLabel(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"])).toBe("23–26 Dec");
    expect(daysLabel(["2026-12-26", "2026-12-23"])).toBe("23, 26 Dec");
    expect(daysLabel(["2026-12-30", "2026-12-31", "2027-01-01"])).toBe("30 Dec – 1 Jan");
    expect(daysLabel(["2026-12-30", "2027-01-02"])).toBe("30 Dec, 2 Jan");
    expect(groupByDay([{ ticketTypeId: "t", sessionId: null, label: "Season Pass", qty: 1, unitPrice: 500, startsAt: null, endsAt: null }], [])).toMatchObject([{ sessionId: null, label: "All days", lines: [{ name: "Season Pass", amount: 500 }] }]);
  });
});
