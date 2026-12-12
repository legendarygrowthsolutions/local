import { describe, expect, it } from "vitest";
import { fssaiProblem, gstinProblem, publicVendor, tidyVendor, vendorLine } from "./vendor";

describe("gstinProblem", () => {
  it("accepts real GSTINs, however they are typed", () => {
    for (const g of ["27AAPFU0939F1ZV", "29AAGCB7383J1Z4", "24AAACC1206D1ZM", " 27aapfu0939f1zv ", "27 AAPFU0939F 1ZV"]) expect(gstinProblem(g)).toBeNull();
  });
  it("catches a wrong length, shape, state code and a mistyped character", () => {
    expect(gstinProblem("27AAPFU0939F1Z")).toMatch(/15 characters/);
    expect(gstinProblem("27AAPFU0939F1AV")).toMatch(/doesn't look like/);
    expect(gstinProblem("00AAPFU0939F1ZV")).toMatch(/state code/);
    expect(gstinProblem("27AAPFU0939F1ZW")).toMatch(/typo/);
    expect(gstinProblem("27AAPFU0993F1ZV")).toMatch(/typo/); // two digits swapped
  });
});

describe("vendor details", () => {
  it("tidies what was typed and is null when empty", () => {
    expect(tidyVendor({ businessName: "  ", gstin: "", phone: null })).toBeNull();
    expect(tidyVendor({ businessName: " Sharma Foods ", gstin: "27aapfu0939f1zv", fssai: "1001 2022 0001 23" })).toEqual({ businessName: "Sharma Foods", gstin: "27AAPFU0939F1ZV", fssai: "10012022000123", contactName: null, phone: null });
    expect(fssaiProblem("10012022000123")).toBeNull();
    expect(fssaiProblem("1234")).toMatch(/14 digits/);
  });
  it("the public copy drops the person and phone", () => {
    const v = tidyVendor({ businessName: "Sharma Foods", contactName: "Asha", phone: "9876543210" })!;
    expect(publicVendor(v)).toEqual({ businessName: "Sharma Foods", gstin: null, fssai: null, contactName: null, phone: null });
    expect(publicVendor(tidyVendor({ contactName: "Asha", phone: "9876543210" }))).toBeNull();
    expect(vendorLine(tidyVendor({ businessName: "Sharma Foods", gstin: "27AAPFU0939F1ZV" }))).toBe("Sharma Foods · GSTIN 27AAPFU0939F1ZV");
    expect(vendorLine(null)).toBe("");
  });
});
