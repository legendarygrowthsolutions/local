import { describe, expect, it } from "vitest";
import {
  brandDisplayName, brandSlugFrom, fsqTags, isGenericName, matchArea, normaliseBrandName, normaliseIndianPhone, placeIndexable, placeSchemaType,
  placeSlugBase, placeTypeBySlug, placeTypeForFsq, placeTypeForFsqLabel, PLACE_TYPES, uniquePlaceSlug,
} from "./places";

describe("place types", () => {
  it("have unique URL slugs and a schema.org type each", () => {
    const slugs = Object.values(PLACE_TYPES).map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const t of Object.values(PLACE_TYPES)) expect(t.schemaType).toMatch(/^[A-Z][A-Za-z]+$/);
    expect(placeTypeBySlug("cafes")?.id).toBe("cafe");
    expect(placeTypeBySlug("nope")).toBeNull();
  });

  it("refine temples by Foursquare category", () => {
    expect(placeSchemaType("temple", ["Community and Government > Spiritual Center > Hindu Temple"])).toBe("HinduTemple");
    expect(placeSchemaType("temple", ["Community and Government > Spiritual Center > Temple"])).toBe("PlaceOfWorship");
    expect(placeSchemaType("lake")).toBe("LakeBodyOfWater");
  });
});

describe("Foursquare category mapping", () => {
  it.each([
    ["Dining and Drinking > Restaurant > Indian Restaurant", "restaurant"],
    ["Dining and Drinking > Cafe, Coffee, and Tea House > Café", "cafe"],
    ["Dining and Drinking > Bar > Pub", "pub"],
    ["Dining and Drinking > Bar > Lounge", "bar"],
    ["Dining and Drinking > Brewery", "brewery"],
    ["Arts and Entertainment > Night Club", "nightclub"],
    ["Travel and Transportation > Lodging > Hotel", "hotel"],
    ["Business and Professional Services > Wedding Hall", "banquet"],
    ["Business and Professional Services > Event Space", "event-space"],
    ["Landmarks and Outdoors > Park > Playground", "park"],
    ["Landmarks and Outdoors > Lake", "lake"],
    ["Arts and Entertainment > Museum > History Museum", "museum"],
    ["Arts and Entertainment > Art Gallery", "gallery"],
    ["Arts and Entertainment > Performing Arts Venue > Concert Hall", "theatre"],
    ["Arts and Entertainment > Movie Theater > Indie Movie Theater", "cinema"],
    ["Sports and Recreation > Gym and Studio > Yoga Studio", "gym"],
    ["Sports and Recreation > Cricket Ground", "sports"],
    ["Landmarks and Outdoors > Monument", "attraction"],
    ["Community and Government > Spiritual Center > Hindu Temple", "temple"],
    ["Retail > Shopping Mall", "mall"],
  ])("%s → %s", (label, type) => expect(placeTypeForFsqLabel(label)).toBe(type));

  it("ignores what isn't a place people go out to", () => {
    expect(placeTypeForFsqLabel("Business and Professional Services > Financial Service > Banking and Finance > ATM")).toBeNull();
    expect(placeTypeForFsqLabel("Retail > Food and Beverage Retail")).toBeNull();
    expect(placeTypeForFsqLabel("Community and Government > Spiritual Center > Mosque")).toBeNull();
    // Prefixes match whole segments only.
    expect(placeTypeForFsqLabel("Dining and Drinking > Barbershop")).toBeNull();
  });

  it("takes the first label that maps, from the ' ; '-joined cell", () => {
    expect(placeTypeForFsq("Retail > Food and Beverage Retail ; Dining and Drinking > Cafe, Coffee, and Tea House > Café")).toBe("cafe");
    expect(placeTypeForFsq(["Dining and Drinking > Brewery", "Dining and Drinking > Restaurant"])).toBe("brewery");
    expect(placeTypeForFsq("")).toBeNull();
  });

  it("derives cuisines and tags", () => {
    expect(fsqTags(["Dining and Drinking > Restaurant > Indian Restaurant > South Indian Restaurant", "Dining and Drinking > Bar > Lounge"])).toEqual({
      cuisines: ["South Indian"],
      tags: ["Lounge"],
    });
  });
});

describe("brand names", () => {
  const areas = ["Dharampeth", "Sitabuldi", "Civil Lines"];
  it("normalise case, punctuation, company forms and branch suffixes", () => {
    const same = [
      "Cafe Coffee Day",
      "Café Coffee Day - Dharampeth",
      "CAFE COFFEE DAY (Sitabuldi)",
      "Cafe Coffee Day, Civil Lines",
      "Cafe Coffee Day Dharampeth",
      "Cafe Coffee Day Pvt. Ltd.",
      "Cafe Coffee Day Nagpur",
    ];
    for (const n of same) expect(normaliseBrandName(n, areas)).toBe("cafe coffee day");
    expect(normaliseBrandName("Domino's Pizza", areas)).toBe("dominos pizza");
    expect(normaliseBrandName("The Habitat", areas)).toBe("habitat");
    expect(normaliseBrandName("Haldiram's & Sons Private Limited", areas)).toBe("haldirams and sons");
  });

  it("spot generic names that mustn't group into one brand", () => {
    expect(isGenericName("hanuman mandir")).toBe(true);
    expect(isGenericName("cafe")).toBe(true);
    expect(isGenericName("shree ganesh restaurant")).toBe(true);
    expect(isGenericName("cafe coffee day")).toBe(false);
    expect(isGenericName("barbeque nation")).toBe(false);
  });

  it("make display names and handles", () => {
    expect(brandDisplayName("Café Coffee Day - Dharampeth")).toBe("Café Coffee Day");
    expect(brandDisplayName("Testbrew Taproom Pvt Ltd")).toBe("Testbrew Taproom");
    expect(brandSlugFrom("Café Coffee Day")).toBe("cafe-coffee-day");
    expect(brandSlugFrom("Domino's Pizza")).toBe("dominos-pizza");
  });
});

describe("phones", () => {
  it.each([
    ["0712 2345678", "+917122345678"],
    ["+91 98230 12345", "+919823012345"],
    ["919823012345", "+919823012345"],
    ["0091-98230-12345", "+919823012345"],
    ["098230 12345", "+919823012345"],
    ["1860 419 5555 / 0712 2000000", "+917122000000"],
  ])("%s → %s", (raw, e164) => expect(normaliseIndianPhone(raw)).toBe(e164));

  it("rejects what isn't a 10-digit Indian number", () => {
    for (const raw of ["", null, "1860 419 5555", "12345", "+44 20 7946 0000", "0000000000"]) expect(normaliseIndianPhone(raw)).toBeNull();
  });
});

describe("place slugs", () => {
  it("are name + area, without repeating the area", () => {
    expect(placeSlugBase("Cafe Coffee Day", "Dharampeth")).toBe("cafe-coffee-day-dharampeth");
    expect(placeSlugBase("Cafe Coffee Day - Dharampeth", "Dharampeth")).toBe("cafe-coffee-day-dharampeth");
    expect(placeSlugBase("Domino's Pizza (Civil Lines)", "Civil Lines")).toBe("dominos-pizza-civil-lines");
    expect(placeSlugBase("Café Mocha", null)).toBe("cafe-mocha");
    expect(placeSlugBase("x".repeat(200), "Area").length).toBeLessThanOrEqual(80);
  });

  it("drop keyword stuffing from listing names", () => {
    expect(placeSlugBase("Ajit Bakery - Best Chocolate Cake and Sweets Shop, Nagpur", "Dharampeth", "Nagpur")).toBe("ajit-bakery-dharampeth");
    expect(placeSlugBase("Wakeupum Cafe Nagpur Best South Indian Restaurant", "Pratap Nagar", "Nagpur")).toBe("wakeupum-cafe-pratap-nagar");
    expect(placeSlugBase("Nagpur Central Mall", null, "Nagpur")).toBe("nagpur-central-mall");
    const long = placeSlugBase("Rajiv Gandhi National Institute of Intellectual Property Management", "Sitabuldi", "Nagpur");
    expect(long.endsWith("-sitabuldi")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(61);
  });

  it("get a numeric suffix when taken", async () => {
    const taken = new Set(["cafe-dharampeth", "cafe-dharampeth-2"]);
    expect(await uniquePlaceSlug("cafe-dharampeth", (s) => taken.has(s))).toBe("cafe-dharampeth-3");
    expect(await uniquePlaceSlug("fresh", (s) => taken.has(s))).toBe("fresh");
  });
});

describe("area matching", () => {
  const areas = [
    { id: "a1", name: "Dharampeth", lat: 21.1418, lng: 79.064 },
    { id: "a2", name: "Civil Lines", lat: 21.1594, lng: 79.0767 },
  ];
  it("prefers an area named in the address, then the nearest within range", () => {
    expect(matchArea(areas, { text: "12 Something Rd, Civil Lines", lat: 21.1418, lng: 79.064 })?.id).toBe("a2");
    expect(matchArea(areas, { text: "", lat: 21.142, lng: 79.065 })?.id).toBe("a1");
    expect(matchArea(areas, { text: "", lat: 21.3, lng: 79.3 })).toBeNull();
  });
});

describe("placeIndexable", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const fresh = "2026-11-01T00:00:00Z";
  const base = { status: "verified", googleBusinessStatus: "OPERATIONAL", googleCheckedAt: fresh };
  it("indexes claimed brands' places, unless hidden", () => {
    expect(placeIndexable({ status: "unverified", googleBusinessStatus: null, googleCheckedAt: null }, { claimed: true }, now)).toBe(true);
    expect(placeIndexable({ ...base, status: "hidden" }, { claimed: true }, now)).toBe(false);
  });
  it("needs verified + OPERATIONAL + a check within 30 days for unclaimed brands", () => {
    expect(placeIndexable(base, { claimed: false }, now)).toBe(true);
    expect(placeIndexable({ ...base, status: "unverified" }, { claimed: false }, now)).toBe(false);
    expect(placeIndexable({ ...base, googleBusinessStatus: "CLOSED_TEMPORARILY" }, { claimed: false }, now)).toBe(false);
    expect(placeIndexable({ ...base, googleCheckedAt: null }, { claimed: false }, now)).toBe(false);
    expect(placeIndexable({ ...base, googleCheckedAt: "2026-11-01T00:00:00Z" }, { claimed: false }, now)).toBe(true);
    expect(placeIndexable({ ...base, googleCheckedAt: "2026-10-31T00:00:00Z" }, { claimed: false }, now)).toBe(false);
    expect(placeIndexable({ ...base, googleCheckedAt: "garbage" }, { claimed: false }, now)).toBe(false);
  });
});
