import { describe, expect, it } from "vitest";
import type { DiscountRule } from "@/lib/discounts/engine";
import { MANUAL_RULE_ID, priceCounterBill, splitFlat } from "./counter-bill";

const where = { listingId: "l1", hostId: "h1" };
const stall = (id: string, gstRate = 0, gstInclusive = true) => ({ id, gstRate, gstInclusive });
const vip: DiscountRule = { id: "r_vip", hostId: "h1", listingId: "l1", name: "VIP 50%", active: true, target: "stall", boothIds: null, kind: "pct", value: 50, maxDiscount: null, audience: "tag", tag: "vip", createdAt: "2026-12-01T00:00:00Z" };
const happy: DiscountRule = { ...vip, id: "r_chai", name: "Chai 10%", value: 10, audience: "everyone", tag: null, boothIds: ["chai"] };

describe("splitFlat", () => {
  it("shares a rupee discount by size, in whole paise, the same way every time", () => {
    expect(splitFlat(3000, [20000, 10000])).toEqual([2000, 1000]);
    expect(splitFlat(1000, [3333, 3333, 3334])).toEqual([334, 333, 333]);
    expect(splitFlat(1, [5000, 5000])).toEqual([1, 0]);
  });
  it("never takes more than the bill, or anything from an empty one", () => {
    expect(splitFlat(99999, [2000, 1000])).toEqual([2000, 1000]);
    expect(splitFlat(500, [0, 0])).toEqual([0, 0]);
    expect(splitFlat(-5, [1000])).toEqual([0]);
  });
});

describe("priceCounterBill", () => {
  const parts = [{ booth: stall("food"), listed: 200 }, { booth: stall("chai"), listed: 100 }];
  it("prices each stall as that stall would, and adds them up", () => {
    expect(priceCounterBill(parts, [], where)).toMatchObject({ listed: 300, discount: 0, total: 300 });
    const withRule = priceCounterBill(parts, [happy], where);
    expect(withRule.parts.map((p) => p.total)).toEqual([200, 90]);
    expect(withRule).toMatchObject({ discount: 10, total: 290 });
  });
  it("gives members their rule only with their tag, and the better of two rules, never both", () => {
    expect(priceCounterBill(parts, [vip, happy], where).total).toBe(290);
    const member = priceCounterBill(parts, [vip, happy], where, { hostTags: ["vip"] });
    expect(member.parts.map((p) => [p.discount?.ruleId, p.total])).toEqual([["r_vip", 100], ["r_vip", 50]]);
    expect(member.total).toBe(150);
  });
  it("a discount by hand replaces the rules: a percentage off every stall, a rupee amount shared", () => {
    const pct = priceCounterBill(parts, [vip], where, { hostTags: ["vip"], manual: { kind: "pct", value: 10, note: "Staff" } });
    expect(pct.parts.map((p) => [p.discount?.ruleId, p.total])).toEqual([[MANUAL_RULE_ID, 180], [MANUAL_RULE_ID, 90]]);
    const flat = priceCounterBill(parts, [vip], where, { manual: { kind: "flat", value: 500 } });
    expect(flat).toMatchObject({ discount: 300, total: 0 });
  });
  it("works out each stall's own GST after its discount", () => {
    const mixed = priceCounterBill([{ booth: stall("food", 5, false), listed: 200 }, { booth: stall("chai", 5, true), listed: 105 }], [], where, { manual: { kind: "pct", value: 50 } });
    expect(mixed.parts.map((p) => [p.total, p.gst])).toEqual([[105, 5], [52.5, 2.5]]);
    expect(mixed).toMatchObject({ gst: 7.5, total: 157.5 });
  });
});
