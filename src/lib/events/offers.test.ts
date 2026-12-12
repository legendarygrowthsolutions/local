import { describe, expect, it } from "vitest";
import { offerFromTiers, platformOffers, sortOffers } from "./offers";

describe("offerFromTiers", () => {
  it("is the cheapest tier still on sale", () => {
    expect(offerFromTiers([{ price: 999, soldOut: false }, { price: 499, soldOut: true }, { price: 799, soldOut: false }])).toEqual({ priceFrom: 799, soldOut: false });
    expect(offerFromTiers([{ price: 499, soldOut: true }, { price: 999, soldOut: true }])).toEqual({ priceFrom: 499, soldOut: true });
    expect(offerFromTiers([{ price: 0, soldOut: false }])).toEqual({ priceFrom: null, soldOut: false });
    expect(offerFromTiers([{ price: 0, soldOut: false }, { price: 300, soldOut: false }])).toEqual({ priceFrom: 0, soldOut: false });
    expect(offerFromTiers([])).toEqual({ priceFrom: null, soldOut: false });
  });
});

describe("sortOffers", () => {
  it("puts the cheapest available platform first and sold-out ones last", () => {
    const o = (source: string, priceFrom: number | null, soldOut = false) => ({ source, priceFrom, soldOut });
    expect(sortOffers([o("bookmyshow", 999), o("ticketwings", 799), o("district", 499, true), o("sortmyscene", 899)]).map((x) => x.source)).toEqual(["ticketwings", "sortmyscene", "bookmyshow", "district"]);
    expect(sortOffers([o("district", 500), o("bookmyshow", 500), o("other", 500)]).map((x) => x.source)).toEqual(["bookmyshow", "district", "other"]);
    expect(sortOffers([o("district", 200), o("bookmyshow", null)]).map((x) => x.source)).toEqual(["bookmyshow", "district"]);
  });
});

describe("platformOffers", () => {
  const bms = "https://in.bookmyshow.com/events/x/ET1";
  const district = "https://www.district.in/events/x";
  it("lists each platform once, cheapest first, and adds the listing's own link when it isn't stored", () => {
    const rows = [{ source: "bookmyshow", url: bms, priceFrom: 999, soldOut: false, checkedAt: "2026-12-11T10:00:00+05:30" }, { source: "district", url: district, priceFrom: 899, soldOut: false, checkedAt: "2026-12-11T10:00:00+05:30" }];
    expect(platformOffers(rows, { url: bms, priceFrom: 1200, soldOut: false }).map((o) => [o.platform, o.priceFrom])).toEqual([["District", 899], ["BookMyShow", 999]]);
    // Not synced since offers existed: the listing's own link still shows, with the listing's price.
    expect(platformOffers([rows[1]], { url: bms, priceFrom: 799, soldOut: false }).map((o) => [o.platform, o.priceFrom, o.checkedAt])).toEqual([["BookMyShow", 799, null], ["District", 899, "2026-12-11T10:00:00+05:30"]]);
    expect(platformOffers([], { url: "https://tickets.example.org/show", priceFrom: null, soldOut: false })).toMatchObject([{ platform: "tickets.example.org", source: "other", priceFrom: null }]);
  });
  it("drops links that aren't web addresses and has nothing to show without any", () => {
    expect(platformOffers([{ source: "district", url: "javascript:alert(1)", priceFrom: 1, soldOut: false, checkedAt: null }], { url: null, priceFrom: null, soldOut: false })).toEqual([]);
  });
});
