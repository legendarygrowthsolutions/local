import { describe, expect, it } from "vitest";
import { moneyParts, splitProblem, splitWords, withSplit } from "./split-payment";

describe("split payments", () => {
  it("needs both parts to be real money", () => {
    expect(splitProblem(100, 150)).toBeNull();
    expect(splitProblem(0.01, 0.02)).toBeNull();
    for (const cash of [null, NaN, 0, -5, 150, 200]) expect(splitProblem(cash, 150)).not.toBeNull();
  });
  it("always adds up, to the paisa", () => {
    expect(moneyParts("split", 100, 150)).toEqual([{ method: "cash", amount: 100 }, { method: "upi", amount: 50 }]);
    expect(moneyParts("split", 0.1, 0.3)).toEqual([{ method: "cash", amount: 0.1 }, { method: "upi", amount: 0.2 }]);
    expect(moneyParts("split", 100, 80)).toEqual([{ method: "cash", amount: 80 }]);
    expect(moneyParts("card", null, 150)).toEqual([{ method: "card", amount: 150 }]);
  });
  it("says both amounts, or only that it was both", () => {
    expect(splitWords(100, 150)).toBe("₹100 cash + ₹50 UPI");
    expect(splitWords(100, null)).toBe("Cash + UPI");
  });
  it("is offered only where cash and UPI both are", () => {
    expect(withSplit(["cash", "upi", "card"])).toEqual(["cash", "upi", "card", "split"]);
    expect(withSplit(["cash", "card"])).toEqual(["cash", "card"]);
  });
});
