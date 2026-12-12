import { describe, expect, it } from "vitest";
import { gstSummary, priceWithGst } from "./gst";

describe("priceWithGst", () => {
  it("charges the menu price when there is no GST", () => {
    expect(priceWithGst(130, { gstRate: 0, gstInclusive: false })).toEqual({ subtotal: 130, taxable: 130, gst: 0, total: 130 });
  });
  it("adds GST on top, to the paisa", () => {
    expect(priceWithGst(130, { gstRate: 5, gstInclusive: false })).toEqual({ subtotal: 130, taxable: 130, gst: 6.5, total: 136.5 });
    expect(priceWithGst(99.99, { gstRate: 18, gstInclusive: false })).toEqual({ subtotal: 99.99, taxable: 99.99, gst: 18, total: 117.99 });
  });
  it("splits GST out of a price that includes it, keeping the total", () => {
    expect(priceWithGst(105, { gstRate: 5, gstInclusive: true })).toEqual({ subtotal: 105, taxable: 100, gst: 5, total: 105 });
    const p = priceWithGst(120, { gstRate: 5, gstInclusive: true });
    expect(p).toEqual({ subtotal: 120, taxable: 114.29, gst: 5.71, total: 120 });
    expect(Math.round((p.taxable + p.gst) * 100)).toBe(12000);
  });
  it("handles fractional rates", () => {
    expect(priceWithGst(200, { gstRate: 2.5, gstInclusive: false }).gst).toBe(5);
  });
  it("describes the setting", () => {
    expect(gstSummary({ gstRate: 0, gstInclusive: true })).toBe("No GST");
    expect(gstSummary({ gstRate: 5, gstInclusive: true })).toBe("Prices include 5% GST");
    expect(gstSummary({ gstRate: 2.5, gstInclusive: false })).toBe("2.5% GST added to the bill");
  });
});
