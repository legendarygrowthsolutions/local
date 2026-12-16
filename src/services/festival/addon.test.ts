import { beforeAll, describe, expect, it, vi } from "vitest";
import type { HoldRequest, OpsPermission, User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { tabsFor } from "@/lib/ops/tabs";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { festivalBookingUsed, holdBooking, payBooking } from "../bookings";
import { resolveOpsContext, type OpsContext } from ".";
import { addonGuests, sellAddon, useAddon as takeAddon } from "./addon";
import { handover } from "./handover";
import { sellAtCounter } from "./sales";
import { recentActivity } from "./handover";
import { opsState } from "./state";
import { festivalStats } from "./stats";

/**
 * Event stalls at the Winter Carnival as it runs now (`setup: "winter"`, no tap cards): the Movie Hall and the
 * Go-Kart Track take their add-on from the guest's ticket QR.
 */
const DAY1 = new Date("2026-12-23T18:00:00+05:30");
const BEFORE = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(DAY1);
setupTestDb(DAY1);

const L = D.listingId;
const B = D.booths;
const T = D.tickets;
let stall: OpsContext;
let counter: OpsContext;

let n = 0;
const key = () => `ad-${process.pid}-${++n}-${newId("k")}`.slice(0, 60);

async function refusal(p: Promise<unknown>): Promise<{ status: number; code: string; message: string; [k: string]: unknown }> {
  try {
    await p;
  } catch (e) {
    const err = e as { status?: number; code?: string; message: string; extra?: Record<string, unknown> };
    if (!err.status) throw e;
    return { status: err.status, code: err.code!, message: err.message, ...err.extra };
  }
  throw new Error("expected the call to be refused");
}

async function buy(user: User, tickets: { ticketTypeId: string; qty: number }[]) {
  const req: HoldRequest = { kind: "listing", targetId: L, tickets, attendee: { name: user.name ?? "Guest", phone: user.phone, answers: {} } };
  vi.setSystemTime(BEFORE);
  try {
    const held = await holdBooking(user.id, req, BEFORE);
    const r = await payBooking(user.id, held.id, { method: "upi", outcome: "success" }, BEFORE);
    expect(r.outcome).toBe("success");
    return r.booking;
  } finally {
    vi.setSystemTime(DAY1);
  }
}
async function staffCtx(permissions: OpsPermission[], boothIds: string[] | null): Promise<OpsContext> {
  const user = await makeUser();
  await repo.festival.staff.insert({ id: newId("es"), listingId: L, phone: user.phone, userId: user.id, name: "Temp staff", boothIds, permissions, status: "active", createdAt: DAY1.toISOString() });
  return (await resolveOpsContext(user, L))!;
}
const find = async (query: string, boothId: string = B.movie) => (await addonGuests(stall, { boothId, query }, DAY1)).guests;
const takeIt = (bookingId: string, qty: number, boothId: string = B.movie, idempotencyKey = key()) => takeAddon(stall, { boothId, bookingId, qty, idempotencyKey }, DAY1);
const usedRows = async (bookingId: string) => (await repo.festival.redemptions.listByListing(L, { kind: "use" })).filter((r) => r.bookingId === bookingId);

beforeAll(async () => {
  await seedFestivalDemo(rootDb(), { setup: "winter" });
  stall = (await resolveOpsContext(await makeUser({ phone: D.staff.booth.phone, name: "Farah" }), L))!;
  counter = (await resolveOpsContext(await makeUser({ phone: D.staff.billing.phone, name: "Bina" }), L))!;
});

describe("event stalls without tap cards", () => {
  it("get a Use ticket screen in place of the card ones", async () => {
    const s = await opsState(stall, DAY1);
    const setup = { walletEnabled: s.wallet.enabled, entryMode: s.entryMode, cardsInUse: s.cardsInUse, foodCounter: s.hasFoodCounter };
    expect(tabsFor("activity", s.me.permissions, setup)).toEqual(["redeem", "shift"]);
    expect(tabsFor("activity", s.me.permissions, { ...setup, walletEnabled: true, cardsInUse: true })).toEqual(["use", "lookup", "shift"]);
  });

  it("show what a scanned ticket holds for the stall and take it, once", async () => {
    const u = await makeUser({ name: "Asha" });
    const b = await buy(u, [{ ticketTypeId: T.entry[0], qty: 2 }, { ticketTypeId: T.movie[0], qty: 2 }]);
    const [g] = await find(`LOCAL:${b.code}`);
    expect(g).toMatchObject({ bookingId: b.id, name: "Asha", verdict: "ok", available: 2 });
    expect(g.lines).toEqual([{ label: "Movie Night", dayLabel: "Day 1", qty: 2, remaining: 2, validToday: true }]);
    // Looking changes nothing.
    expect(await festivalBookingUsed(b.id)).toBe(false);

    const k = key();
    const first = await takeIt(b.id, 1, B.movie, k);
    expect(first).toMatchObject({ taken: { qty: 1, label: "Movie Hall" }, guest: { verdict: "ok", available: 1 } });
    // The same request again (a retry after a dropped connection) takes nothing more.
    expect(await takeIt(b.id, 1, B.movie, k)).toEqual(first);
    expect((await usedRows(b.id)).map((r) => [r.qty, r.boothId, r.operatorId, r.cardId])).toEqual([[1, B.movie, stall.user.id, null]]);
    expect(await festivalBookingUsed(b.id)).toBe(true);

    expect((await takeIt(b.id, 1)).guest).toMatchObject({ verdict: "used", available: 0 });
    expect(await refusal(takeIt(b.id, 1))).toMatchObject({ status: 409, code: "not_enough_left", remaining: 0 });
    expect((await find(u.phone))[0]).toMatchObject({ bookingId: b.id, verdict: "used" });
    // The booking ID in any form, and the number however it is typed, find the same guest.
    for (const query of [`bk-${b.code}`, `https://tonite.in/book/done/bk-${b.code}`, `+91 ${u.phone}`, `0${u.phone}`]) expect((await find(query))[0], query).toMatchObject({ bookingId: b.id });
    expect(await refusal(find("LCLZZZZZZ"))).toMatchObject({ status: 404, message: "No booking with that ID for this event" });
    expect(await refusal(find("hello there"))).toMatchObject({ status: 400 });
    // Nothing for the other stall on this ticket.
    expect((await find(b.code, B.kart))[0]).toMatchObject({ verdict: "none", available: 0 });
    expect(await refusal(takeIt(b.id, 1, B.kart))).toMatchObject({ code: "not_enough_left" });
  });

  it("take today's ticket before the any-day one from a membership, and refuse more than is left without taking any", async () => {
    const u = await makeUser({ name: "Meera" });
    const b = await buy(u, [{ ticketTypeId: T.membership, qty: 1 }, { ticketTypeId: T.movie[0], qty: 1 }, { ticketTypeId: T.movie[1], qty: 1 }]);
    const [g] = await find(b.code);
    // Day 2's seat isn't usable today.
    expect(g).toMatchObject({ verdict: "ok", available: 2, memberTags: ["VIP"] });
    expect(await refusal(takeIt(b.id, 3))).toMatchObject({ code: "not_enough_left", remaining: 2 });
    expect(await usedRows(b.id)).toEqual([]);

    await takeIt(b.id, 1);
    const ents = await repo.festival.entitlements.byBooking(b.id);
    const movie = (sessionId: string | null) => ents.find((e) => e.kind === "addon" && e.itemKey === "movie-night" && e.sessionId === sessionId)!;
    expect([movie(D.sessionIds[0]).used, movie(null).used, movie(D.sessionIds[1]).used]).toEqual([1, 0, 0]);
    await takeIt(b.id, 1);
    expect([movie(D.sessionIds[0]).used, (await repo.festival.entitlements.byId(movie(null).id))!.used]).toEqual([1, 1]);
    expect((await find(b.code))[0]).toMatchObject({ verdict: "used", available: 0 });
    // The membership's ride is still there for the kart track.
    expect((await takeIt(b.id, 1, B.kart)).taken).toEqual({ qty: 1, label: "Go-Kart Track" });
  });

  it("take one request across today's ticket and the membership's", async () => {
    const u = await makeUser({ name: "Kabir" });
    const b = await buy(u, [{ ticketTypeId: T.membership, qty: 1 }, { ticketTypeId: T.movie[0], qty: 1 }]);
    expect((await takeIt(b.id, 2)).guest.available).toBe(0);
    expect((await usedRows(b.id)).map((r) => r.qty)).toEqual([1, 1]);
  });

  it("refuse an unpaid or cancelled booking, the wrong booth, and staff without the stall", async () => {
    const u = await makeUser({ name: "Ravi" });
    const b = await buy(u, [{ ticketTypeId: T.entry[0], qty: 1 }, { ticketTypeId: T.movie[0], qty: 1 }]);
    await rootDb().updateTable("bookings").set({ amountDue: 25000 }).where("id", "=", b.id).execute();
    expect((await find(b.code))[0]).toMatchObject({ verdict: "unpaid", available: 0 });
    expect(await refusal(takeIt(b.id, 1))).toMatchObject({ code: "payment_due" });
    await rootDb().updateTable("bookings").set({ amountDue: 0 }).where("id", "=", b.id).execute();

    expect(await refusal(takeIt(b.id, 1, B.food))).toMatchObject({ code: "wrong_booth" });
    expect(await refusal(takeAddon(counter, { boothId: B.movie, bookingId: b.id, qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 403 });
    const elsewhere = await staffCtx(["charge"], [B.kart]);
    expect(await refusal(addonGuests(elsewhere, { boothId: B.movie, query: b.code }, DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(find("LCLNOSUCH1"))).toMatchObject({ status: 404 });

    await rootDb().updateTable("bookings").set({ status: "cancelled" }).where("id", "=", b.id).execute();
    expect((await find(b.code))[0]).toMatchObject({ verdict: "invalid", available: 0 });
    expect(await refusal(takeIt(b.id, 1))).toMatchObject({ code: "booking_invalid" });
    expect(await usedRows(b.id)).toEqual([]);
  });

  it("show in the stall's activity and the organiser's stats", async () => {
    const u = await makeUser({ name: "Zoya" });
    const b = await buy(u, [{ ticketTypeId: T.entry[0], qty: 1 }, { ticketTypeId: T.movie[0], qty: 1 }]);
    const before = (await festivalStats(L, {}, DAY1)).booths.find((x) => x.boothId === B.movie)!.admits;
    await takeIt(b.id, 1);
    const stats = await festivalStats(L, {}, DAY1);
    expect(stats.booths.find((x) => x.boothId === B.movie)!.admits).toBe(before + 1);
    expect((await recentActivity(stall, { boothId: B.movie, limit: 5 }))[0].summary).toContain("Used 1");
  });

  it("say the event isn't on, rather than that the guest holds nothing, on a day outside the event", async () => {
    const u = await makeUser({ name: "Isha" });
    const b = await buy(u, [{ ticketTypeId: T.membership, qty: 1 }]);
    const [g] = (await addonGuests(stall, { boothId: B.movie, query: b.code }, BEFORE)).guests;
    expect(g).toMatchObject({ verdict: "none", available: 0 });
    expect(g.message).toContain("isn't on today");
    expect(await refusal(takeAddon(stall, { boothId: B.movie, bookingId: b.id, qty: 1, idempotencyKey: key() }, BEFORE))).toMatchObject({ code: "not_enough_left" });
    expect((await find(b.code))[0]).toMatchObject({ verdict: "ok", available: 1 });
  });

  it("are refused once tap cards are switched on: the card is tapped instead", async () => {
    const u = await makeUser({ name: "Noor" });
    const b = await buy(u, [{ ticketTypeId: T.entry[0], qty: 1 }, { ticketTypeId: T.movie[0], qty: 1 }]);
    const l = (await repo.listings.byId(L))!;
    await repo.listings.update(L, { festival: { ...l.festival!, wallet: { ...l.festival!.wallet, enabled: true } } });
    try {
      expect(await refusal(find(b.code))).toMatchObject({ code: "wrong_booth" });
      expect(await refusal(takeIt(b.id, 1))).toMatchObject({ code: "wrong_booth" });
    } finally {
      await repo.listings.update(L, { festival: l.festival! });
    }
    expect((await takeIt(b.id, 1)).taken.qty).toBe(1);
  });

  describe("selling at the stall", () => {
    const version = () => repo.listings.opsVersion(L);
    const sell = async (who: { bookingId: string } | { customer: { name: string; phone: string } }, qty: number, expectedTotal: number, extra: Record<string, unknown> = {}, ctx = stall) =>
      sellAddon(ctx, { boothId: B.movie, qty, method: "cash", expectedTotal, version: await version(), idempotencyKey: key(), ...who, ...extra } as Parameters<typeof sellAddon>[1], DAY1);

    it("sells to a new mobile number, takes the cash and uses it in one step", async () => {
      const phone = "9811100001";
      const none = await addonGuests(stall, { boothId: B.movie, query: phone }, DAY1);
      expect(none).toMatchObject({ guests: [], phone });
      const k = key();
      const input = { boothId: B.movie, customer: { name: "Tara", phone }, qty: 2, method: "upi" as const, expectedTotal: 500, version: await version(), idempotencyKey: k };
      const r = await sellAddon(stall, input, DAY1);
      expect(r).toMatchObject({ sale: { total: 500, method: "upi" }, taken: { qty: 2, label: "Movie Hall" }, guest: { name: "Tara", phone, verdict: "used", available: 0 } });
      // The same request again makes no second booking and uses nothing more.
      expect(await sellAddon(stall, input, DAY1)).toEqual(r);
      const [g] = await find(phone);
      expect(g.lines).toEqual([{ label: "Movie Night", dayLabel: "Day 1", qty: 2, remaining: 0, validToday: true }]);
      const b = (await repo.bookings.byCode(r.sale.code))!;
      expect(b).toMatchObject({ status: "confirmed", paymentMethod: "upi", amountDue: 0, attendee: { name: "Tara", phone } });
      expect((await usedRows(b.id)).map((x) => [x.qty, x.boothId])).toEqual([[2, B.movie]]);
      // The money is the stall operator's to hand over, at this stall.
      const mine = (await handover(stall, null, DAY1)).filter((x) => x.boothId === B.movie);
      expect(mine.reduce((sum, x) => sum + x.upi, 0)).toBe(500);
      expect(mine.reduce((sum, x) => sum + x.counterSales, 0)).toBe(500);
    });

    it("sells one more to a guest who has used theirs, leaving what else they hold alone", async () => {
      const u = await makeUser({ name: "Asha" });
      const b = await buy(u, [{ ticketTypeId: T.entry[0], qty: 1 }, { ticketTypeId: T.entry[1], qty: 1 }, { ticketTypeId: T.movie[0], qty: 1 }, { ticketTypeId: T.movie[1], qty: 1 }]);
      await takeIt(b.id, 1);
      const r = await sell({ bookingId: b.id }, 1, 250);
      expect(r).toMatchObject({ sale: { total: 250 }, taken: { qty: 1 }, guest: { verdict: "used" } });
      const day2 = (await repo.festival.entitlements.byBooking(b.id)).find((e) => e.sessionId === D.sessionIds[1] && e.kind === "addon")!;
      expect(day2.used).toBe(0);
    });

    it("refuses a wrong total, staff who may not sell, and a day the event isn't on", async () => {
      expect(await refusal(sell({ customer: { name: "", phone: "9811100002" } }, 1, 200))).toMatchObject({ status: 409, code: "stale_catalog" });
      const chargeOnly = await staffCtx(["charge"], [B.movie]);
      expect(await refusal(sell({ customer: { name: "", phone: "9811100002" } }, 1, 250, {}, chargeOnly))).toMatchObject({ status: 403 });
      expect(await refusal(sell({ customer: { name: "", phone: "9811100002" } }, 1, 250, {}, counter))).toMatchObject({ status: 403 });
      expect((await addonGuests(stall, { boothId: B.movie, query: "9811100002" }, DAY1)).guests).toEqual([]);
      expect(await refusal(sellAddon(stall, { boothId: B.movie, customer: { name: "", phone: "9811100002" }, qty: 1, method: "cash", expectedTotal: 250, version: await version(), idempotencyKey: key() }, BEFORE))).toMatchObject({ code: "not_valid_today" });
    });

    it("lets a stall sell nothing but its own add-on", async () => {
      const u = await makeUser({ name: "Dev" });
      const b = await buy(u, [{ ticketTypeId: T.entry[0], qty: 1 }]);
      const attempt = sellAtCounter(stall, { boothId: B.movie, bookingId: b.id, lines: [{ ticketTypeId: T.membership, qty: 1 }], method: "cash", expectedTotal: 10000, version: await version(), idempotencyKey: key() }, DAY1);
      expect(await refusal(attempt)).toMatchObject({ code: "wrong_booth" });
      // Nor through a food stall they also work, nor by naming no booth at all.
      const pass = async (boothId: string | null) => sellAtCounter(stall, { boothId, bookingId: b.id, lines: [{ ticketTypeId: T.membership, qty: 1 }], method: "cash", expectedTotal: 10000, version: await version(), idempotencyKey: key() }, DAY1);
      expect(await refusal(pass(B.food))).toMatchObject({ code: "wrong_booth" });
      expect(await refusal(pass(null))).toMatchObject({ code: "wrong_booth" });
      expect((await repo.bookings.listByUser(u.id)).length).toBe(1);
    });
  });
});
