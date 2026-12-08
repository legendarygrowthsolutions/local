import { describe, expect, it } from "vitest";
import type { Place } from "@/contracts";
import { abs } from "./seo";
import { brandJsonLd, brandOrgId, hoursRows, openingHoursSpecification, placeJsonLd, placeMapUrl, placeNodeId } from "./seo-places";

const S = "https://schema.org/";
const city = { slug: "nagpur", name: "Nagpur", state: "Maharashtra" };
const brand = { id: "h1", slug: "cafe-coffee-day", name: "Café Coffee Day", claimed: false, cityId: "c1", bio: "", instagram: "ccd", website: "cafecoffeeday.com" };

function place(patch: Partial<Place> = {}): Place {
  return {
    id: "pl1", hostId: "h1", cityId: "c1", areaId: "a1", slug: "cafe-coffee-day-dharampeth", name: "Café Coffee Day", type: "cafe",
    address: "Law College Square", postcode: "440010", lat: 21.14, lng: 79.06, phone: "+917122345678", website: "cafecoffeeday.com", email: null,
    instagram: null, openingHours: null, priceRange: 2, cuisines: ["Coffee"], tags: [], media: [], description: null, venueId: null, status: "unverified",
    source: "fsq", fsqPlaceId: "f1", fsqCategories: [], fsqRefreshedAt: null, googlePlaceId: null, googleBusinessStatus: null, googleCheckedAt: null,
    createdAt: "2026-01-01", updatedAt: "2026-01-01", ...patch,
  };
}

describe("opening hours", () => {
  const weekdays = [1, 2, 3, 4, 5].map((day) => ({ day, opens: "09:00", closes: "22:00" }));
  it("groups days that share hours; 24 hours becomes 00:00–23:59", () => {
    const spec = openingHoursSpecification([...weekdays, { day: 6, opens: "00:00", closes: "00:00" }, { day: 0, opens: "00:00", closes: "00:00" }]);
    expect(spec).toEqual([
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((d) => S + d), opens: "09:00", closes: "22:00" },
      { "@type": "OpeningHoursSpecification", dayOfWeek: [`${S}Saturday`, `${S}Sunday`], opens: "00:00", closes: "23:59" },
    ]);
    expect(openingHoursSpecification(null)).toEqual([]);
    expect(openingHoursSpecification([])).toEqual([]);
  });
  it("display rows merge consecutive days, Monday first", () => {
    expect(hoursRows([...weekdays, { day: 6, opens: "18:00", closes: "02:30" }])).toEqual([
      { days: "Mon–Fri", hours: "9 AM – 10 PM" },
      { days: "Sat", hours: "6 PM – 2:30 AM" },
      { days: "Sun", hours: "Closed" },
    ]);
    expect(hoursRows([0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, opens: "00:00", closes: "00:00" })))).toEqual([{ days: "Every day", hours: "Open 24 hours" }]);
  });
});

describe("placeMapUrl", () => {
  it("uses the Google place id when known, else coordinates", () => {
    expect(placeMapUrl(place())).toBe("https://www.google.com/maps/search/?api=1&query=21.14,79.06");
    expect(placeMapUrl(place({ googlePlaceId: "ChIJ123" }))).toBe(
      "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Coffee%20Day%2C%20Law%20College%20Square&query_place_id=ChIJ123",
    );
  });
});

describe("placeJsonLd", () => {
  it("is the place's type, linked to its brand by @id, with address, geo and brief events", () => {
    const ld = placeJsonLd({ place: place(), schemaType: "CafeOrCoffeeShop", city, brand, events: [{ title: "Open mic", href: "/nagpur/e/open-mic", startsAt: "2026-12-10T13:30:00.000Z" }] });
    const id = placeNodeId("nagpur", "cafe-coffee-day-dharampeth");
    expect(id).toBe(`${abs("/nagpur/p/cafe-coffee-day-dharampeth")}#place`);
    expect(ld).toMatchObject({
      "@type": "CafeOrCoffeeShop",
      "@id": id,
      url: abs("/nagpur/p/cafe-coffee-day-dharampeth"),
      address: { "@type": "PostalAddress", streetAddress: "Law College Square", postalCode: "440010", addressLocality: "Nagpur", addressRegion: "Maharashtra", addressCountry: "IN" },
      geo: { "@type": "GeoCoordinates", latitude: 21.14, longitude: 79.06 },
      telephone: "+917122345678",
      priceRange: "₹₹",
      servesCuisine: ["Coffee"],
      sameAs: ["https://cafecoffeeday.com/"],
      parentOrganization: { "@id": brandOrgId("cafe-coffee-day") },
      event: [{ "@type": "Event", name: "Open mic", url: abs("/nagpur/e/open-mic"), startDate: "2026-12-10T19:00:00+05:30", location: { "@id": id } }],
    });
    expect(ld).not.toHaveProperty("aggregateRating");
  });
  it("servesCuisine only on food establishments", () => {
    expect(placeJsonLd({ place: place({ type: "gym", cuisines: ["Coffee"] }), schemaType: "ExerciseGym", city, brand })).not.toHaveProperty("servesCuisine");
  });
});

describe("brandJsonLd", () => {
  const places = [{ citySlug: "nagpur", slug: "a" }, { citySlug: "nagpur", slug: "b" }];
  it("Organization at /b/<slug>#org with its places as subOrganization", () => {
    const ld = brandJsonLd({ brand, places, cities: [city] });
    expect(ld).toMatchObject({ "@type": "Organization", "@id": `${abs("/b/cafe-coffee-day")}#org`, url: abs("/b/cafe-coffee-day"), subOrganization: [{ "@id": placeNodeId("nagpur", "a") }, { "@id": placeNodeId("nagpur", "b") }] });
    // Unclaimed: imported Instagram/website aren't asserted as the brand's own profiles.
    expect(ld).not.toHaveProperty("sameAs");
    expect(brandJsonLd({ brand: { ...brand, claimed: true }, places })).toMatchObject({ sameAs: ["https://www.instagram.com/ccd", "https://cafecoffeeday.com/"] });
  });
});
