import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computePrice, feeLabel, formatINR, gstInside } from "./index";

const fees = { convenienceFeePct: 3.75, convenienceFeeFlat: 0, gstOnFeePct: 18, absorbFeeAllowed: true };

const r = (n: number) => Math.round(n * 100) / 100;

describe("pricing", () => {
  it("adds convenience fee and GST on the fee", () => {
    expect(computePrice(1000, fees)).toEqual({ subtotal: 1000, discount: 0, convenienceFee: 37.5, gstOnFee: 6.75, total: 1044.25 });
  });
  it("tpl_private_ticketed carries 3.75% fee and 18% GST on the fee", () => {
    const tpls = JSON.parse(readFileSync(join(process.cwd(), "src/db/seed/reference/templates.json"), "utf8")) as { id: string; fees: typeof fees }[];
    const t = tpls.find((x) => x.id === "tpl_private_ticketed")!;
    expect(computePrice(1000, t.fees)).toEqual({ subtotal: 1000, discount: 0, convenienceFee: 37.5, gstOnFee: 6.75, total: 1044.25 });
  });
  it("is zero for free bookings", () => {
    expect(computePrice(0, fees).total).toBe(0);
  });
  it("caps percentage coupons", () => {
    const p = computePrice(4000, fees, { code: "X", type: "pct", value: 10, maxDiscount: 200, description: "" });
    expect(p.discount).toBe(200);
    expect(p.convenienceFee).toBe(142.5);
  });
  it("adds ticket GST on top, after the discount, as its own line", () => {
    const items = [{ qty: 2, unitPrice: 500, gstPct: 18 }, { qty: 1, unitPrice: 200 }];
    const p = computePrice(1200, fees, null, null, items);
    expect(p.gstOnTickets).toBe(180);
    expect(p.total).toBe(r(1200 + 180 + p.convenienceFee + p.gstOnFee));
    const off = computePrice(1200, fees, { code: "X", type: "flat", value: 600, maxDiscount: 600, description: "" }, null, items);
    expect(off.gstOnTickets).toBe(90);
    expect(computePrice(1200, fees, null, null, [{ qty: 1, unitPrice: 1200 }]).gstOnTickets).toBeUndefined();
  });
  it("records GST already inside the price without charging it", () => {
    const p = computePrice(100, fees, null, null, [{ qty: 1, unitPrice: 100, gstPct: 18, gstInclusive: true }]);
    expect(p).toEqual({ subtotal: 100, discount: 0, convenienceFee: 3.75, gstOnFee: 0.68, gstInTickets: 15.25, total: 104.43 });
    // Included, added and GST-free tickets in one order, with half of it discounted.
    const mixed = [{ qty: 1, unitPrice: 118, gstPct: 18, gstInclusive: true }, { qty: 1, unitPrice: 100, gstPct: 18 }, { qty: 1, unitPrice: 299 }];
    const off = computePrice(517, fees, { code: "X", type: "pct", value: 50, maxDiscount: 1000, description: "" }, null, mixed);
    expect(off).toMatchObject({ discount: 258.5, gstInTickets: 9, gstOnTickets: 9 });
    expect(off.total).toBe(r(258.5 + 9 + off.convenienceFee + off.gstOnFee));
    expect(gstInside(mixed, 517)).toEqual({ gstInTickets: 18 });
    expect(gstInside([{ qty: 1, unitPrice: 299 }], 299)).toEqual({});
  });
  it("labels the fee a template charges", () => {
    expect(feeLabel(fees)).toBe("3.75%");
    expect(feeLabel({ convenienceFeePct: 5, convenienceFeeFlat: 10 })).toBe("5% + ₹10");
    expect(feeLabel({ convenienceFeePct: 0, convenienceFeeFlat: 0 })).toBeNull();
  });
  it("formats rupees in the Indian system", () => {
    expect(formatINR(125000)).toBe("₹1,25,000");
    expect(formatINR(1044.25)).toBe("₹1,044.25");
    expect(formatINR(0, { free: "Free" })).toBe("Free");
  });
});
