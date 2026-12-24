import { beforeAll, describe, expect, it, vi } from "vitest";
import { OpsFoodBillSchema, type HoldRequest, type OpsPermission, type User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { LOOKUP_HINT } from "@/lib/ops/lookup";
import { tabsFor } from "@/lib/ops/tabs";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { holdBooking, payBooking } from "../bookings";
import { resolveOpsContext, type OpsContext } from ".";
import { findGuest } from "./boxoffice";
import { createFoodBill, foodBills, foodGuest, refundFoodBill } from "./counter";
import { scanCode } from "./gate";
import { handover } from "./handover";
import { opsState } from "./state";
import { festivalExportCsv, festivalStats } from "./stats";

/**
 * The Winter Carnival as it runs now (`setup: "winter"`): no tap cards, QR entry, and one food billing
 * counter that takes the order for every stall. Driven through the staff-portal services.
 */
const DAY1 = new Date("2026-12-23T18:00:00+05:30");
const BEFORE = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(DAY1);
setupTestDb(DAY1);

const L = D.listingId;
const B = D.booths;
const MOMOS = "bi_wc_food1_2"; // ₹100 at Food Court 1
const FRIES = "bi_wc_food1_4"; // ₹90
const CHAI = "bi_wc_chai_1"; // ₹20 at the Chai Stall

let counter: OpsContext;
let stall: OpsContext;
let desk: OpsContext;
let gate: OpsContext;

let n = 0;
const key = () => `fc-${process.pid}-${++n}-${newId("k")}`.slice(0, 60);
const version = () => repo.listings.opsVersion(L);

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

const order = async (items: [string, number][], expectedTotal: number, extra: Record<string, unknown> = {}) =>
  OpsFoodBillSchema.parse({ boothId: B.billing, items: items.map(([itemId, qty]) => ({ itemId, qty })), method: "cash", expectedTotal, version: await version(), idempotencyKey: key(), ...extra });

beforeAll(async () => {
  await seedFestivalDemo(rootDb(), { setup: "winter" });
  counter = (await resolveOpsContext(await makeUser({ phone: D.staff.billing.phone, name: "Bina" }), L))!;
  stall = (await resolveOpsContext(await makeUser({ phone: D.staff.booth.phone, name: "Farah" }), L))!;
  desk = (await resolveOpsContext(await makeUser({ phone: D.staff.desk.phone, name: "Dev" }), L))!;
  gate = (await resolveOpsContext(await makeUser({ phone: D.staff.gate.phone, name: "Gita" }), L))!;
});

describe("an event without tap cards", () => {
  it("shows staff no card screens: the gate scans, the box office finds and sells, stalls see counter orders", async () => {
    const at = async (c: OpsContext, type: Parameters<typeof tabsFor>[0]) => {
      const s = await opsState(c, DAY1);
      expect(s).toMatchObject({ cardsInUse: false, hasFoodCounter: true, entryMode: "qr", wallet: { enabled: false } });
      return tabsFor(type, s.me.permissions, { walletEnabled: s.wallet.enabled, entryMode: s.entryMode, cardsInUse: s.cardsInUse, foodCounter: s.hasFoodCounter });
    };
    expect(await at(gate, "gate")).toEqual(["scan", "shift"]);
    expect(await at(desk, "desk")).toEqual(["boxoffice", "scan", "sell", "shift"]);
    expect(await at(desk, "topup")).toEqual(["shift"]);
    expect(await at(stall, "fnb")).toEqual(["orders", "menu"]);
    expect(await at(counter, "billing")).toEqual(["bill", "orders", "shift"]);
  });

  it("gives the billing counter every stall's menu, and nobody else", async () => {
    const s = await opsState(counter, DAY1);
    expect(s.foodStalls.map((b) => [b.id, b.items.length])).toEqual([[B.food, 6], [B.chai, 3]]);
    expect((await opsState(stall, DAY1)).foodStalls).toEqual([]);
  });

  it("box office and gate see what a guest bought, the VIP ticket included", async () => {
    const u = await makeUser({ name: "Meera" });
    const b = await buy(u, [{ ticketTypeId: D.tickets.membership, qty: 1 }, { ticketTypeId: D.tickets.entry[0], qty: 1 }, { ticketTypeId: D.tickets.dj[0], qty: 2 }]);
    const found = await findGuest(desk, { query: b.code }, DAY1);
    expect(found.guests[0].memberTags).toEqual(["VIP"]);
    expect(found.guests[0].tickets.map((t) => [t.qty, t.name, t.kind, t.tags])).toEqual(expect.arrayContaining([[1, "Event Membership", "pass", ["VIP"]], [2, expect.stringContaining("DJ"), "addon", []]]));
    const scanned = await scanCode(gate, { code: b.code }, DAY1);
    expect(scanned.verdict).toBe("ok");
    expect(scanned.booking!.tickets.some((t) => t.name === "Event Membership")).toBe(true);
  });
});

describe("the food billing counter", () => {
  it("bills two stalls in one go: one bill, a kitchen order per stall, each with its own number", async () => {
    const bill = await createFoodBill(counter, await order([[MOMOS, 2], [CHAI, 3]], 260, { note: "less spicy" }), DAY1);
    expect(bill).toMatchObject({ total: 260, listed: 260, discount: 0, method: "cash", boothId: B.billing, operatorName: "Food billing (demo)", refund: null });
    expect(bill.parts.map((p) => [p.boothId, p.total, p.items.map((i) => [i.name, i.qty])])).toEqual([[B.food, 200, [["Veg Momos", 2]]], [B.chai, 60, [["Masala Chai", 3]]]]);
    const next = await createFoodBill(counter, await order([[CHAI, 1]], 20), DAY1);
    expect(next.billNo).toBe(bill.billNo + 1);
    expect(next.parts[0].orderNo).toBe(bill.parts[1].orderNo + 1);

    // The stall sees only its own part, and no payment details.
    const atChai = await foodBills(stall, { boothId: B.chai, day: "2026-12-23" });
    expect(atChai.bills.map((b) => [b.total, b.parts.length, b.phone])).toEqual([[20, 1, null], [60, 1, null]]);
    expect(atChai.stats).toMatchObject({ bills: 2, sales: 80, byMethod: [] });
    expect((await foodBills(counter, { boothId: B.billing })).stats).toMatchObject({ bills: 2, sales: 280, byMethod: [{ method: "cash", amount: 280 }] });
  });

  it("the same request sent twice makes one bill; a wrong total is refused with the new one", async () => {
    const input = await order([[FRIES, 1]], 90, { method: "upi" });
    const a = await createFoodBill(counter, input, DAY1);
    const b = await createFoodBill(counter, input, DAY1);
    expect(b.id).toBe(a.id);
    expect(await refusal(createFoodBill(counter, await order([[FRIES, 1]], 45), DAY1))).toMatchObject({ status: 409, code: "stale_catalog" });
  });

  it("gives a VIP half price when their number or ticket is given, read by the server", async () => {
    const u = await makeUser({ name: "Vik" });
    const b = await buy(u, [{ ticketTypeId: D.tickets.membership, qty: 1 }]);
    const byCode = await foodGuest(counter, { query: b.code });
    expect(byCode).toMatchObject({ by: "code", phone: u.phone, bookingId: b.id, tagKeys: ["vip"], memberTags: ["VIP"] });
    expect(byCode.tickets.map((t) => t.name)).toContain("Event Membership");
    expect(await foodGuest(counter, { query: u.phone })).toMatchObject({ by: "phone", bookingId: b.id, memberTags: ["VIP"] });
    // The booking ID in any form, the number however it is typed; anything else is told what to type.
    for (const query of [`bk-${b.code}`, `LOCAL:${b.code.toLowerCase()}`, `https://tonite.in/book/done/bk-${b.code}`])
      expect(await foodGuest(counter, { query }), query).toMatchObject({ by: "code", bookingId: b.id, memberTags: ["VIP"] });
    expect(await foodGuest(counter, { query: `+91 ${u.phone}` })).toMatchObject({ by: "phone", phone: u.phone, bookingId: b.id });
    expect(await refusal(foodGuest(counter, { query: "LCLZZZZZZ" }))).toMatchObject({ status: 404, message: "No booking with that ID for this event" });
    expect(await refusal(foodGuest(counter, { query: "hello there" }))).toMatchObject({ status: 400, message: LOOKUP_HINT });

    // Full price claimed for a VIP: refused. Half price for a stranger: refused.
    expect(await refusal(createFoodBill(counter, await order([[MOMOS, 1], [CHAI, 1]], 120, { phone: u.phone }), DAY1))).toMatchObject({ code: "stale_catalog" });
    expect(await refusal(createFoodBill(counter, await order([[MOMOS, 1], [CHAI, 1]], 60, { phone: "9811111111" }), DAY1))).toMatchObject({ code: "stale_catalog" });
    const bill = await createFoodBill(counter, await order([[MOMOS, 1], [CHAI, 1]], 60, { bookingId: b.id, method: "card" }), DAY1);
    expect(bill).toMatchObject({ total: 60, discount: 60, phone: u.phone, guestName: "Vik", bookingCode: b.code, memberTags: ["VIP"] });
    expect(bill.parts.map((p) => [p.total, p.discount?.ruleId, p.discount?.amount])).toEqual([[50, D.vipFoodRuleId, 50], [10, D.vipFoodRuleId, 10]]);
  });

  it("a discount by hand needs its own permission and a reason, replaces the member discount, and is logged", async () => {
    const plain = await staffCtx(["bill"], [B.billing]);
    const manual = { kind: "flat", value: 30, note: "Organiser's guest" };
    expect(await refusal(createFoodBill(plain, await order([[MOMOS, 2], [CHAI, 5]], 270, { manual }), DAY1))).toMatchObject({ status: 403 });
    expect(OpsFoodBillSchema.safeParse({ ...(await order([[MOMOS, 1]], 50)), manual: { kind: "pct", value: 50, note: "" } }).success).toBe(false);

    const bill = await createFoodBill(counter, await order([[MOMOS, 2], [CHAI, 5]], 270, { manual }), DAY1);
    // ₹30 across ₹200 and ₹100, by share.
    expect(bill.parts.map((p) => [p.listed, p.discount?.amount, p.total])).toEqual([[200, 20, 180], [100, 10, 90]]);
    expect(bill).toMatchObject({ total: 270, discount: 30, manual: { note: "Organiser's guest" } });
    const logged = await repo.festival.opsEvents.listByListing(L, { kind: "food_discount" });
    expect(logged.some((e) => e.operatorId === counter.user.id && String(e.data?.billId) === bill.id)).toBe(true);
  });

  it("only a billing counter bills, only for food stalls of this event, and only with the permission", async () => {
    expect(await refusal(createFoodBill(stall, await order([[CHAI, 1]], 20), DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(createFoodBill(counter, await order([[CHAI, 1]], 20, { boothId: B.chai }), DAY1))).toMatchObject({ status: 403 });
    const anywhere = await staffCtx(["bill"], null);
    expect(await refusal(createFoodBill(anywhere, await order([[CHAI, 1]], 20, { boothId: B.chai }), DAY1))).toMatchObject({ code: "wrong_booth" });
    expect(await refusal(createFoodBill(counter, await order([["bi_nope", 1]], 20), DAY1))).toMatchObject({ code: "stale_catalog" });
    expect(await refusal(foodBills(gate, { boothId: B.billing }))).toMatchObject({ status: 403 });
  });

  it("cancels a bill once: the stalls and the operator's handover give it back", async () => {
    const before = await festivalStats(L, {}, DAY1);
    const bill = await createFoodBill(counter, await order([[MOMOS, 1], [CHAI, 2]], 140, { method: "upi" }), DAY1);
    const mid = await festivalStats(L, {}, DAY1);
    const booth = (s: typeof mid, id: string) => s.booths.find((b) => b.boothId === id)!;
    expect(booth(mid, B.food).revenue - booth(before, B.food).revenue).toBe(100);
    expect(booth(mid, B.chai).revenue - booth(before, B.chai).revenue).toBe(40);
    expect(mid.foodCounter!.revenue - before.foodCounter!.revenue).toBe(140);
    const mine = (rows: Awaited<ReturnType<typeof handover>>) => rows.find((r) => r.operatorId === counter.user.id && r.boothId === B.billing)!;
    const upiBefore = mine(await handover(counter, null, DAY1)).upi;

    const input = { note: "Wrong order", idempotencyKey: key() };
    expect(await refusal(refundFoodBill(stall, bill.id, { note: "no", idempotencyKey: key() }, DAY1))).toMatchObject({ status: 403 });
    const cancelled = await refundFoodBill(counter, bill.id, input, DAY1);
    expect(cancelled.refund).toMatchObject({ note: "Wrong order", operatorName: "Food billing (demo)" });
    expect((await refundFoodBill(counter, bill.id, input, DAY1)).id).toBe(bill.id);
    expect(await refusal(refundFoodBill(counter, bill.id, { note: "Again", idempotencyKey: key() }, DAY1))).toMatchObject({ code: "already_refunded" });

    const after = await festivalStats(L, {}, DAY1);
    expect(booth(after, B.food).revenue).toBe(booth(before, B.food).revenue);
    expect(after.foodCounter).toMatchObject({ revenue: before.foodCounter!.revenue, cancelled: before.foodCounter!.cancelled + 1, bills: before.foodCounter!.bills + 1 });
    const row = mine(await handover(counter, null, DAY1));
    expect(row.upi).toBe(upiBefore - 140);
    expect(after.operators.find((o) => o.operatorId === counter.user.id)!.foodSales).toBe(row.foodSales);
    expect((await foodBills(counter, { boothId: B.billing, status: "refunded" })).bills.map((b) => b.id)).toEqual([bill.id]);

    const csv = await festivalExportCsv(L, "food", {}, DAY1);
    expect(csv.split("\n").filter((l) => l.includes("Wrong order"))).toHaveLength(2);
  });

  it("a bill paid part cash, part UPI: the counter's totals split it, and a refund takes both back", async () => {
    const till = await staffCtx(["bill", "refund"], [B.billing]);
    const before = (await foodBills(counter, { boothId: B.billing })).stats.byMethod;
    const bill = await createFoodBill(till, await order([[MOMOS, 1], [CHAI, 3]], 160, { method: "split", cashPart: 100 }), DAY1);
    expect(bill).toMatchObject({ total: 160, method: "split", cashPart: 100 });
    const now = Object.fromEntries((await foodBills(till, { boothId: B.billing })).stats.byMethod.map((m) => [m.method, m.amount]));
    const was = Object.fromEntries(before.map((m) => [m.method, m.amount]));
    expect((now.cash ?? 0) - (was.cash ?? 0)).toBe(100);
    expect((now.upi ?? 0) - (was.upi ?? 0)).toBe(60);
    expect(await refusal(createFoodBill(till, await order([[CHAI, 1]], 20, { method: "split", cashPart: 20 }), DAY1))).toMatchObject({ status: 400 });
    await refundFoodBill(till, bill.id, { note: "wrong order", idempotencyKey: key() }, DAY1);
    const after = Object.fromEntries((await foodBills(till, { boothId: B.billing })).stats.byMethod.map((m) => [m.method, m.amount]));
    expect([after.cash ?? 0, after.upi ?? 0]).toEqual([was.cash ?? 0, was.upi ?? 0]);
  });
});

describe("switching tap cards off at an event that already issued some", () => {
  it("hides every card screen, keeps the cards and their money, and brings them back with the switch", async () => {
    const l = (await repo.listings.byId(L))!;
    await rootDb().insertInto("walletCards").values({ id: newId("wc"), listingId: L, uid: "OLDCARD01", userId: null, bookingId: null, holderName: "Earlier guest", holderPhone: "9822222222", status: "active", issuedBy: desk.user.id, issuedBoothId: null, issuedAt: BEFORE.toISOString(), replacedById: null }).execute();
    expect(await opsState(desk, DAY1)).toMatchObject({ cardsInUse: false, wallet: { enabled: false } });
    await repo.listings.update(L, { festival: { ...l.festival!, wallet: { ...l.festival!.wallet, enabled: true } } });
    expect(await opsState(desk, DAY1)).toMatchObject({ cardsInUse: true });
    expect((await repo.festival.cards.listByListing(L)).map((c) => c.uid)).toContain("OLDCARD01");
    await repo.listings.update(L, { festival: l.festival! });
  });
});
