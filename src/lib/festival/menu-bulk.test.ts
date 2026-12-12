import { describe, expect, it } from "vitest";
import { BULK_MAX_ITEMS, parseMenuLines } from "./menu-bulk";

describe("parseMenuLines", () => {
  it("reads a name and a price from the common ways of writing a line", () => {
    const { items, problems } = parseMenuLines(["Pav Bhaji, 120", "Cold Coffee 80", "Veg Momos\t100", "- Masala Fries - ₹90", "Water Bottle: Rs. 20/-", "Thali = 1,200", "Pepsi 500ml 40", "Free Sample 0"].join("\n"));
    expect(problems).toEqual([]);
    expect(items).toEqual([
      { name: "Pav Bhaji", price: 120 },
      { name: "Cold Coffee", price: 80 },
      { name: "Veg Momos", price: 100 },
      { name: "Masala Fries", price: 90 },
      { name: "Water Bottle", price: 20 },
      { name: "Thali", price: 1200 },
      { name: "Pepsi 500ml", price: 40 },
      { name: "Free Sample", price: 0 },
    ]);
  });

  it("skips blank lines and reports the lines it can't use, by line number", () => {
    const { items, problems } = parseMenuLines(["Pav Bhaji 120", "", "Lassi", "150", "pav  bhaji 130", "Chai 15", `${"x".repeat(61)} 10`, "Gold Thali 200000"].join("\n"), ["CHAI"]);
    expect(items).toEqual([{ name: "Pav Bhaji", price: 120 }]);
    expect(problems.map((p) => [p.line, p.why])).toEqual([
      [3, "Needs a name and a price, like: Pav Bhaji, 120"],
      [4, "Needs a name and a price, like: Pav Bhaji, 120"],
      [5, "Listed twice"],
      [6, "Already on the menu"],
      [7, "Name is longer than 60 characters"],
      [8, "Price is above ₹1,00,000"],
    ]);
  });

  it("stops at the most that can be added at once", () => {
    const { items, problems } = parseMenuLines(Array.from({ length: BULK_MAX_ITEMS + 2 }, (_, i) => `Item ${i + 1}, 10`).join("\n"));
    expect(items).toHaveLength(BULK_MAX_ITEMS);
    expect(problems).toHaveLength(2);
  });
});
