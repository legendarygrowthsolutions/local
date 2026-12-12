import { describe, expect, it } from "vitest";
import { audienceLabel, bestDiscount, ruleAmount, ruleApplies, ruleValueLabel, tagKey, tagLabel, type DiscountContext, type DiscountRule } from "./engine";

let n = 0;
const rule = (patch: Partial<DiscountRule> = {}): DiscountRule => ({ id: `dr_${++n}`, hostId: "h1", listingId: "l1", name: "Rule", active: true, target: "stall", boothIds: null, kind: "pct", value: 10, maxDiscount: null, audience: "everyone", tag: null, createdAt: `2026-12-01T00:00:${String(n).padStart(2, "0")}Z`, ...patch });
const stall: DiscountContext = { target: "stall", listingId: "l1", hostId: "h1", boothId: "b1" };
const tickets: DiscountContext = { target: "tickets", listingId: "l1", hostId: "h1" };

describe("ruleAmount", () => {
  it("percent, capped; flat; never more than the bill; paise are exact", () => {
    expect(ruleAmount(rule({ value: 10 }), 210)).toBe(21);
    expect(ruleAmount(rule({ value: 10, maxDiscount: 15 }), 210)).toBe(15);
    expect(ruleAmount(rule({ value: 12.5 }), 99)).toBe(12.38);
    expect(ruleAmount(rule({ kind: "flat", value: 50 }), 210)).toBe(50);
    expect(ruleAmount(rule({ kind: "flat", value: 50 }), 30)).toBe(30);
    expect(ruleAmount(rule({ value: 100 }), 80)).toBe(80);
    expect(ruleAmount(rule({ value: 150 }), 80)).toBe(80);
    expect(ruleAmount(rule({ active: false }), 210)).toBe(0);
    expect(ruleAmount(rule({ value: 0 }), 210)).toBe(0);
    expect(ruleAmount(rule(), 0)).toBe(0);
  });
});

describe("ruleApplies", () => {
  it("where: the right kind of sale, organiser, event and stall", () => {
    expect(ruleApplies(rule(), stall)).toBe(true);
    expect(ruleApplies(rule(), tickets)).toBe(false);
    expect(ruleApplies(rule({ hostId: "h2" }), stall)).toBe(false);
    expect(ruleApplies(rule({ listingId: "l2" }), stall)).toBe(false);
    expect(ruleApplies(rule({ listingId: null }), stall)).toBe(true);
    expect(ruleApplies(rule({ boothIds: ["b2"] }), stall)).toBe(false);
    expect(ruleApplies(rule({ boothIds: ["b1", "b2"] }), stall)).toBe(true);
    // Platform rules are for tickets, on any listing; never for stall payments.
    expect(ruleApplies(rule({ hostId: null, listingId: null, target: "tickets" }), { ...tickets, hostId: "h9", listingId: "l9" })).toBe(true);
    expect(ruleApplies(rule({ hostId: null, listingId: null, target: "stall" }), stall)).toBe(false);
  });
  it("who: a tag from the right scope, or a first-time customer on tickets", () => {
    const prime = rule({ audience: "tag", tag: "prime member" });
    expect(ruleApplies(prime, stall)).toBe(false);
    expect(ruleApplies(prime, { ...stall, hostTags: ["prime member"] })).toBe(true);
    expect(ruleApplies(prime, { ...stall, platformTags: ["prime member"] })).toBe(false);
    const platform = rule({ hostId: null, listingId: null, target: "tickets", audience: "tag", tag: "prime member" });
    expect(ruleApplies(platform, { ...tickets, hostTags: ["prime member"] })).toBe(false);
    expect(ruleApplies(platform, { ...tickets, platformTags: new Set(["prime member"]) })).toBe(true);
    const first = rule({ target: "tickets", audience: "first_time" });
    expect(ruleApplies(first, tickets)).toBe(false);
    expect(ruleApplies(first, { ...tickets, firstTime: true })).toBe(true);
    expect(ruleApplies(rule({ audience: "first_time" }), { ...stall, firstTime: true })).toBe(false);
    expect(ruleApplies(rule({ audience: "tag", tag: null }), { ...stall, hostTags: [""] })).toBe(false);
  });
});

describe("bestDiscount", () => {
  it("gives the single largest discount, never a sum", () => {
    const rules = [rule({ name: "Happy hour", value: 10 }), rule({ name: "Prime", audience: "tag", tag: "prime member", value: 20, maxDiscount: 30 }), rule({ name: "Flat", kind: "flat", value: 25 })];
    expect(bestDiscount(rules, 100, stall)).toMatchObject({ name: "Flat", amount: 25 });
    expect(bestDiscount(rules, 400, stall)).toMatchObject({ name: "Happy hour", amount: 40 });
    expect(bestDiscount(rules, 120, { ...stall, hostTags: ["prime member"] })).toMatchObject({ name: "Flat", amount: 25 });
    expect(bestDiscount(rules, 140, { ...stall, hostTags: ["prime member"] })).toMatchObject({ name: "Prime", amount: 28, audience: "tag", tag: "prime member" });
    expect(bestDiscount([], 100, stall)).toBeNull();
    expect(bestDiscount([rule({ active: false })], 100, stall)).toBeNull();
  });
  it("a tie goes to the older rule, whatever order they arrive in", () => {
    const a = rule({ name: "A", kind: "flat", value: 20 });
    const b = rule({ name: "B", value: 20 });
    expect(bestDiscount([a, b], 100, stall)?.name).toBe("A");
    expect(bestDiscount([b, a], 100, stall)?.name).toBe("A");
  });
});

describe("labels", () => {
  it("reads naturally", () => {
    expect(tagKey("  Prime   Member ")).toBe("prime member");
    expect([tagLabel("vip"), tagLabel("vvip gold"), tagLabel("prime member")]).toEqual(["VIP", "VVIP Gold", "Prime Member"]);
    expect(ruleValueLabel({ kind: "pct", value: 10, maxDiscount: 200 })).toBe("10% off, up to ₹200");
    expect(ruleValueLabel({ kind: "flat", value: 50, maxDiscount: null })).toBe("₹50 off");
    expect(audienceLabel({ audience: "tag", tag: "prime member" })).toBe("Prime Member members");
    expect(audienceLabel({ audience: "first_time", tag: null })).toBe("First-time customers");
  });
});
