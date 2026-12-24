import { beforeAll, describe, expect, it, vi } from "vitest";
import { OpsFoodBillSchema, type OpsPermission } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { resolveOpsContext, type OpsContext } from ".";
import { boothStats } from "./booth-stats";
import { createFoodBill, foodBills, refundFoodBill } from "./counter";
import { festivalStats, opsFestivalStats } from "./stats";

const DAY1 = new Date("2026-12-23T18:00:00+05:30");
const DAY2 = new Date("2026-12-24T19:00:00+05:30");
vi.setSystemTime(DAY1);
setupTestDb(DAY1);

const L = D.listingId;
const B = D.booths;
const MOMOS = "bi_wc_food1_2"; // ₹100 at Food Court 1
const CHAI = "bi_wc_chai_1"; // ₹20 at the Chai Stall

let counter: OpsContext;
let vendor: OpsContext;

async function staffCtx(permissions: OpsPermission[], boothIds: string[] | null): Promise<OpsContext> {
  const user = await makeUser();
  await repo.festival.staff.insert({ id: newId("es"), listingId: L, phone: user.phone, userId: user.id, name: "Temp", boothIds, permissions, status: "active", createdAt: DAY1.toISOString() });
  return (await resolveOpsContext(user, L))!;
}
const bill = async (items: [string, number][], expectedTotal: number, now: Date, extra = {}) =>
  createFoodBill(counter, OpsFoodBillSchema.parse({ boothId: B.billing, items: items.map(([itemId, qty]) => ({ itemId, qty })), method: "cash", expectedTotal, version: await repo.listings.opsVersion(L), idempotencyKey: newId("booth-stats-key"), ...extra }), now);

beforeAll(async () => {
  await seedFestivalDemo(rootDb(), { setup: "winter" });
  counter = (await resolveOpsContext(await makeUser({ phone: D.staff.billing.phone }), L))!;
  vendor = await staffCtx(["menu"], [B.chai]);
  await bill([[MOMOS, 2], [CHAI, 3]], 260, DAY1, { method: "split", cashPart: 60 });
  const dropped = await bill([[CHAI, 5]], 100, DAY1);
  vi.setSystemTime(DAY2);
  await bill([[CHAI, 1]], 20, DAY2);
  // Cancelled the day after it was made.
  await refundFoodBill(counter, dropped.id, { note: "Changed their mind", idempotencyKey: newId("booth-stats-key") }, DAY2);
});

describe("a counter's own stats", () => {
  it("show a stall only its part of each order, without how it was paid", async () => {
    const { stats, money } = await boothStats(vendor, { boothId: B.chai }, DAY2);
    expect(money).toBe(true);
    expect(stats).toMatchObject({ orders: 2, sales: 80, cancelled: { orders: 1, amount: 100 }, collected: null, items: [{ name: "Masala Chai", qty: 4, amount: 80 }] });
    expect(stats.byDay.slice(0, 2)).toMatchObject([{ sales: 60, orders: 1 }, { sales: 20, orders: 1 }]);
    expect(stats.byHour).toMatchObject([{ hour: 18, orders: 1 }, { hour: 19, orders: 1 }]);
    expect(JSON.stringify(stats)).not.toContain("Momos");
  });

  it("agree with the Orders screen on each day, and with the event stats overall", async () => {
    for (const day of ["2026-12-23", "2026-12-24"]) {
      const { stats } = await boothStats(vendor, { boothId: B.chai, day }, DAY2);
      const orders = (await foodBills(vendor, { boothId: B.chai, day })).stats;
      expect([stats.sales, stats.orders, stats.cancelled.amount]).toEqual([orders.sales, orders.bills - orders.cancelledBills, orders.cancelled]);
    }
    const row = (await festivalStats(L, {}, DAY2)).booths.find((b) => b.boothId === B.chai)!;
    expect((await boothStats(vendor, { boothId: B.chai }, DAY2)).stats.sales).toBe(row.revenue);
  });

  it("show the billing counter its bills and the money by method", async () => {
    const { stats } = await boothStats(counter, { boothId: B.billing }, DAY2);
    expect(stats).toMatchObject({ orders: 2, sales: 280, collected: [{ method: "cash", amount: 80 }, { method: "upi", amount: 200 }] });
  });

  it("are refused at someone else's booth, without that booth's work, and never open the event's stats", async () => {
    await expect(boothStats(vendor, { boothId: B.food }, DAY2)).rejects.toMatchObject({ status: 403 });
    await expect(boothStats(vendor, { boothId: B.billing }, DAY2)).rejects.toMatchObject({ status: 403 });
    await expect(boothStats(await staffCtx(["lookup"], null), { boothId: B.chai }, DAY2)).rejects.toMatchObject({ status: 403 });
    await expect(boothStats(vendor, {}, DAY2)).rejects.toMatchObject({ status: 400 });
    await expect(opsFestivalStats(vendor.user, L, {}, DAY2)).rejects.toMatchObject({ status: 403 });
  });

  it("open for every kind of booth", async () => {
    const all = await staffCtx(["stats"], null);
    for (const b of [B.gate, B.desk, B.topup, B.movie]) expect((await boothStats(all, { boothId: b }, DAY2)).stats).toMatchObject({ orders: 0, sales: 0, admits: 0 });
  });
});
