import { describe, expect, it } from "vitest";
import { hyphenPath, idLikePattern, idVariants, urlId } from "./url-id";

describe("ids in page addresses", () => {
  it("writes every underscore as a hyphen", () => {
    expect(urlId("l_winter_carnival")).toBe("l-winter-carnival");
    expect(urlId("h_-F_ZdZCVvsGr")).toBe("h--F-ZdZCVvsGr");
    expect(urlId("l_man_devfest-nagpur-2026")).toBe("l-man-devfest-nagpur-2026");
  });

  it("lists the stored ids an address id could stand for, the real one among them", () => {
    for (const id of ["l_winter_carnival", "h_-F_ZdZCVvsGr", "l_man_devfest-nagpur-2026", "bk_LCL2XYQ5A"]) {
      const v = idVariants(urlId(id))!;
      expect(v).toContain(id);
      expect(new Set(v).size).toBe(v.length);
    }
    expect(idVariants("bk-LCL2XYQ5A")).toEqual(["bk_LCL2XYQ5A", "bk-LCL2XYQ5A"]);
  });

  it("refuses anything that is not an id, and falls back to a pattern for very long ones", () => {
    expect(idVariants("a b")).toEqual([]);
    expect(idVariants("x%")).toEqual([]);
    expect(idLikePattern("x%")).toBeNull();
    const long = "l-" + Array.from({ length: 14 }, (_, i) => `w${i}`).join("-");
    expect(idVariants(long)).toBeNull();
    expect(idLikePattern("l-a_b")).toBe("l_a_b");
  });

  it("sends old underscore links to the hyphen address", () => {
    expect(hyphenPath("/ops/l_winter_carnival/stats")).toBe("/ops/l-winter-carnival/stats");
    expect(hyphenPath("/book/done/bk_LCL2XYQ5A")).toBe("/book/done/bk-LCL2XYQ5A");
    expect(hyphenPath("/host/listings/l_a_b/festival")).toBe("/host/listings/l-a-b/festival");
    expect(hyphenPath("/ops/l-winter-carnival")).toBeNull();
    expect(hyphenPath("/ops/login")).toBeNull();
    expect(hyphenPath("/x/tok_en")).toBeNull();
    expect(hyphenPath("/nagpur/e/winter-carnival")).toBeNull();
  });
});
