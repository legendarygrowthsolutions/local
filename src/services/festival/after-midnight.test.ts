import { beforeAll, describe, expect, it, vi } from "vitest";
import { OpsFoodBillSchema, type HoldRequest, type User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { festivalSaleItems } from "@/lib/festival/cart";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { holdBooking, payBooking } from "../bookings";
import { loadInventory } from "../inventory";
import { resolveOpsContext, type OpsContext } from ".";
import { useAddon as takeAddon } from "./addon";
import { boothStats } from "./booth-stats";
import { createFoodBill, refundFoodBill } from "./counter";
import { admit, scanCode } from "./gate";
import { handover } from "./handover";
import { sellAtCounter } from "./sales";
import { fillFestival } from "./config";
import { opsState } from "./state";
import { festivalStats } from "./stats";

/** What staff do between midnight and 6 AM belongs to the night that just ended. The demo event is 23-26 Dec, 16:00-23:00. */
const at = (s: string) => new Date(`2026-12-${s}:00+05:30`);
const BEFORE = at("10T12:00");
const [D1, D2, , D4] = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];
vi.setSystemTime(BEFORE);
setupTestDb(BEFORE);

const L = D.listingId;
const B = D.booths;
const T = D.tickets;
const CHAI = "bi_wc_chai_1"; // ₹20
let counter: OpsContext, desk: OpsContext, gate: OpsContext, stall: OpsContext;
let n = 0;
const key = () => `am-${process.pid}-${++n}-${newId("k")}`.slice(0, 60);

async function code(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "ok";
}
async function buy(user: User, tickets: { ticketTypeId: string; qty: number }[]) {
  const req: HoldRequest = { kind: "listing", targetId: L, tickets, attendee: { name: user.name ?? "Guest", phone: user.phone, answers: {} } };
  const held = await holdBooking(user.id, req, BEFORE);
  return (await payBooking(user.id, held.id, { method: "upi", outcome: "success" }, BEFORE)).booking;
}
const bill = async (now: Date) =>
  createFoodBill(counter, OpsFoodBillSchema.parse({ boothId: B.billing, items: [{ itemId: CHAI, qty: 1 }], method: "cash", expectedTotal: 20, version: await repo.listings.opsVersion(L), idempotencyKey: key() }), now);
const sell = async (ticketTypeId: string, total: number, now: Date) =>
  sellAtCounter(desk, { boothId: B.desk, customer: { name: "Late", phone: "9811100077" }, lines: [{ ticketTypeId, qty: 1 }], method: "cash", expectedTotal: total, version: await repo.listings.opsVersion(L), idempotencyKey: key() } as Parameters<typeof sellAtCounter>[1], now);

beforeAll(async () => {
  await seedFestivalDemo(rootDb(), { setup: "winter" });
  const as = async (phone: string) => (await resolveOpsContext(await makeUser({ phone }), L))!;
  counter = await as(D.staff.billing.phone);
  desk = await as(D.staff.desk.phone);
  gate = await as(D.staff.gate.phone);
  const user = await makeUser();
  await repo.festival.staff.insert({ id: newId("es"), listingId: L, phone: user.phone, userId: user.id, name: "Movie staff", boothIds: [B.movie], permissions: ["charge"], status: "active", createdAt: BEFORE.toISOString() });
  stall = (await resolveOpsContext(user, L))!;
});

describe("after midnight", () => {
  it.each([
    ["23T23:59", D1],
    ["24T00:15", D1],
    ["24T06:00", D2],
    ["27T00:15", D4],
    ["27T06:00", "2026-12-27"],
  ])("a food bill at %s counts on %s, in the event's stats, the counter's own and the handover", async (when, day) => {
    const now = at(when);
    const read = async () => ({
      event: (await festivalStats(L, { day }, now)).foodCounter?.revenue ?? 0,
      booth: (await boothStats(counter, { boothId: B.billing, day }, now)).stats.sales,
      shift: (await handover(counter, null, now)).filter((r) => r.boothId === B.billing).reduce((s, r) => s + r.cash, 0),
    });
    const was = await read();
    const made = await bill(now);
    expect(made).toMatchObject({ day, createdAt: now.toISOString() }); // the clock time stays real
    expect(await read()).toEqual({ event: was.event + 20, booth: was.booth + 20, shift: was.shift + 20 });
    expect((await festivalStats(L, {}, now)).today).toBe(day);
  });

  it("cancelling last night's bill after midnight comes off last night", async () => {
    const was = (await festivalStats(L, { day: D4 }, at("26T22:00"))).foodCounter?.revenue ?? 0;
    const made = await bill(at("26T22:00"));
    const back = await refundFoodBill(counter, made.id, { note: "Never came", idempotencyKey: key() }, at("27T00:20"));
    expect(back.refund?.at).toBe(at("27T00:20").toISOString());
    expect((await festivalStats(L, { day: D4 }, at("27T00:30"))).foodCounter!.revenue).toBe(was);
  });

  it("food billed on a date with no event gets its own day in the stats", async () => {
    await bill(at("22T19:00"));
    const s = await festivalStats(L, { day: "2026-12-22" }, at("22T20:00"));
    expect(s.days[0]).toMatchObject({ day: "2026-12-22", sessionId: null });
    expect(s.foodCounter!.revenue).toBe(20);
  });

  it("the gate and the stalls still take last night's tickets until 6 AM, never the next day's", async () => {
    const b = await buy(await makeUser({ name: "Isha" }), [{ ticketTypeId: T.entry[0], qty: 2 }, { ticketTypeId: T.entry[1], qty: 1 }, { ticketTypeId: T.movie[0], qty: 2 }]);
    const late = at("24T00:15");
    const seen = await scanCode(gate, { code: b.code }, late);
    expect(seen).toMatchObject({ verdict: "ok", booking: { entryToday: { sessionId: D.sessionIds[0] } } });
    await admit(gate, { entitlementId: seen.booking!.entryToday!.id, qty: 1, boothId: B.gate, idempotencyKey: key() } as Parameters<typeof admit>[1], late);
    const day2 = seen.booking!.entries.find((e) => e.sessionId === D.sessionIds[1])!;
    expect(await code(admit(gate, { entitlementId: day2.id, qty: 1, boothId: B.gate, idempotencyKey: key() } as Parameters<typeof admit>[1], late))).toBe("not_valid_today");
    const use = (now: Date) => takeAddon(stall, { boothId: B.movie, bookingId: b.id, qty: 1, idempotencyKey: key() }, now);
    await use(late);
    expect((await repo.festival.redemptions.listByListing(L)).filter((r) => r.bookingId === b.id).map((r) => r.day)).toEqual([D1, D1]);
    expect(await code(use(at("24T06:00")))).toBe("not_enough_left");
    expect((await scanCode(gate, { code: b.code }, at("24T06:00"))).booking!.entryToday!.sessionId).toBe(D.sessionIds[1]);
  });

  it("the box office sells the last night until 6 AM and hands the money over with it; online stays closed", async () => {
    const late = at("27T00:15");
    const state = await opsState(desk, late);
    expect(state.todaySessionId).toBe(D.sessionIds[3]);
    const item = state.saleItems.find((i) => i.kind === "entry" && i.sessionId === D.sessionIds[3])!;
    const cash = async (day: string) => (await handover(desk, day, late)).reduce((s, r) => s + r.cash, 0);
    const [was, next] = [await cash(D4), await cash("2026-12-27")];
    await sell(T.entry[3], item.price, late);
    expect(await cash(D4)).toBe(was + item.price);
    expect(await cash("2026-12-27")).toBe(next);
    expect(await code(sell(T.entry[3], item.price, at("27T06:00")))).toBe("session_unavailable");
    const inv = (await loadInventory([(await repo.listings.byId(L))!], late)).get(L)!;
    expect(festivalSaleItems(inv.tickets, inv.sessions, { channel: "online", now: late }).some((i) => i.available)).toBe(false);
  });
});

describe("the event sets when its day ends", () => {
  it.each([
    [0, "24T01:00", D2],
    [180, "24T01:00", D1],
    [180, "24T03:00", D2],
  ])("with days ending %i minutes after midnight, a 20 rupee bill at %s counts once, on %s", async (dayEndsMins, when, day) => {
    const stored = (await repo.listings.byId(L))!.festival!;
    const usual = counter;
    try {
      await repo.listings.setFestival(L, { ...fillFestival(stored), dayEndsMins });
      counter = (await resolveOpsContext((await repo.users.byId(usual.user.id)) as User, L))!;
      const now = at(when);
      const revenue = async (d: string) => (await festivalStats(L, { day: d }, now)).foodCounter?.revenue ?? 0;
      const other = day === D1 ? D2 : D1;
      const was = [await revenue(day), await revenue(other)];
      expect((await bill(now)).day).toBe(day);
      expect([await revenue(day), await revenue(other)]).toEqual([was[0] + 20, was[1]]);
      expect((await opsState(counter, now)).todaySessionId).toBe(D.sessionIds[day === D1 ? 0 : 1]);
    } finally {
      await repo.listings.setFestival(L, stored);
      counter = usual;
    }
  });
});
