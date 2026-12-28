import { describe, expect, it } from "vitest";
import { getHostProfile, getListingDetail, getVenueDetail, searchListings } from "@/services/discover";
import { setupTestDb } from "@/test/db";
import { at, makeListing } from "@/test/fixtures";
import { abs, eventJsonLd, hostJsonLd, istISO, MAX_EVENT_OCCURRENCES, openingHoursFromLabel, serializeJsonLd, venueJsonLd } from "./seo";

setupTestDb();

const S = "https://schema.org/";
const IST = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/;
type Offer = { price: number; priceCurrency: string; availability: string; validFrom: string; url: string; name?: string };
type Ev = Record<string, unknown> & { offers?: Offer[]; startDate: string; endDate: string };

async function eventsFor(opts: Parameters<typeof makeListing>[0]) {
  const { listing } = await makeListing(opts);
  const d = await getListingDetail("mumbai", listing.slug);
  return { d, events: eventJsonLd(d) as Ev[] };
}

describe("eventJsonLd", () => {
  it("single-date event: one Event with the required and recommended fields", async () => {
    const { d, events } = await eventsFor({ sessionDays: [3] });
    expect(events).toHaveLength(1);
    const e = events[0];
    const url = abs(d.card.href);
    expect(e).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Event",
      name: d.listing.title,
      description: d.listing.description,
      startDate: at(3, 19 * 60),
      endDate: at(3, 22 * 60),
      eventStatus: `${S}EventScheduled`,
      eventAttendanceMode: `${S}OfflineEventAttendanceMode`,
      image: [...d.listing.media.map(abs), `${url}/opengraph-image`],
      organizer: { "@type": "Organization", name: d.host.brandName, "@id": `${abs(`/b/${d.host.slug}`)}#org`, url: abs(`/b/${d.host.slug}`) },
      isAccessibleForFree: false,
      url,
    });
    expect(e.location).toMatchObject({ "@type": "Place", name: d.listing.venueName, address: { "@type": "PostalAddress", addressCountry: "IN" } });
    expect(e.offers).toEqual([{ "@type": "Offer", name: "Ticket 1", price: 500, priceCurrency: "INR", availability: `${S}InStock`, validFrom: istISO(d.listing.createdAt), url }]);
    for (const v of [e.startDate, e.endDate, e.offers![0].validFrom]) expect(v).toMatch(IST);
  });

  it("multi-session listing: one Event per occurrence, each with its own dates and availability", async () => {
    const { d, events } = await eventsFor({
      sessionDays: [9, 2, 5],
      tickets: [
        { name: "Early", sessionIndex: 0, qty: 10, sold: 10 }, // day 9 sold out
        { name: "Regular", sessionIndex: 1 },
        { name: "Regular", sessionIndex: 2, price: 700 },
      ],
    });
    expect(events.map((e) => e.startDate)).toEqual([at(2), at(5), at(9)]);
    expect(events.map((e) => e.endDate)).toEqual([at(2, 22 * 60), at(5, 22 * 60), at(9, 22 * 60)]);
    expect(new Set(events.map((e) => e["@id"])).size).toBe(3);
    expect(events.map((e) => e.offers!.map((o) => [o.price, o.availability]))).toEqual([
      [[500, `${S}InStock`]],
      [[700, `${S}InStock`]],
      [[500, `${S}SoldOut`]],
    ]);
    for (const e of events) expect(e.url).toBe(abs(d.card.href));
  });

  it(`caps occurrences at the ${MAX_EVENT_OCCURRENCES} soonest`, async () => {
    const days = Array.from({ length: MAX_EVENT_OCCURRENCES + 5 }, (_, i) => i + 1);
    const { events } = await eventsFor({ sessionDays: days.reverse() });
    expect(events).toHaveLength(MAX_EVENT_OCCURRENCES);
    expect(events[0].startDate).toBe(at(1));
    expect(events.at(-1)!.startDate).toBe(at(MAX_EVENT_OCCURRENCES));
  });

  it("session sold out at capacity marks every offer for that occurrence SoldOut", async () => {
    const { events } = await eventsFor({ sessionDays: [4], sessionCapacity: 0 });
    expect(events[0].offers!.every((o) => o.availability === `${S}SoldOut`)).toBe(true);
  });

  it("passes are offered on every occurrence with their own stock", async () => {
    const { events } = await eventsFor({
      listing: { templateId: "tpl_ticket_multi" },
      sessionDays: [3, 4],
      tickets: [
        { name: "Day 1", sessionIndex: 0 },
        { name: "Day 2", sessionIndex: 1 },
        { name: "Season pass", isPass: true, price: 1200, qty: 5, sold: 5 },
      ],
    });
    expect(events.map((e) => e.offers!.map((o) => `${o.name}:${o.availability.replace(S, "")}`))).toEqual([
      ["Day 1:InStock", "Season pass:SoldOut"],
      ["Day 2:InStock", "Season pass:SoldOut"],
    ]);
  });

  it("tickets sold only at the venue aren't offered: they can't be bought at the event's address", async () => {
    const { events } = await eventsFor({
      sessionDays: [3],
      tickets: [{ name: "Entry" }, { name: "Go-Karting ride", price: 200, channel: "counter" }],
    });
    expect(events[0].offers!.map((o) => o.name)).toEqual(["Entry"]);
  });

  it("free RSVP event: price 0 and isAccessibleForFree", async () => {
    const { events } = await eventsFor({ listing: { templateId: "tpl_rsvp" }, tickets: [{ name: "RSVP", price: 0 }] });
    expect(events[0].isAccessibleForFree).toBe(true);
    expect(events[0].offers).toMatchObject([{ price: 0, priceCurrency: "INR", availability: `${S}InStock` }]);
  });

  it("free info-only listing (no booking, zero capacity) still gets an open, free offer", async () => {
    const { events } = await eventsFor({ listing: { templateId: "tpl_info" }, sessionCapacity: 0, tickets: [] });
    expect(events[0].isAccessibleForFree).toBe(true);
    expect(events[0].offers).toMatchObject([{ price: 0, priceCurrency: "INR", availability: `${S}InStock` }]);
  });

  it("venue not announced: the city only, with no placeholder name or map point", async () => {
    const { d, events } = await eventsFor({ listing: { venueName: "Venue to be announced" } });
    expect(events[0].location).toEqual({
      "@type": "Place",
      name: d.city.name,
      address: { "@type": "PostalAddress", addressLocality: d.city.name, addressRegion: d.city.state, addressCountry: "IN" },
    });
  });

  it("omits image when the listing has no media", async () => {
    const { events } = await eventsFor({ listing: { media: [] } });
    expect(events[0]).not.toHaveProperty("image");
  });
});

describe("dates and escaping", () => {
  it("istISO normalises UTC stamps to +05:30", () => {
    expect(istISO("2026-11-13T13:30:00.000Z")).toBe("2026-11-13T19:00:00+05:30");
    expect(istISO("2026-11-13T19:00:00+05:30")).toBe("2026-11-13T19:00:00+05:30");
    expect(istISO("2026-11-13T20:00:00.000Z")).toBe("2026-11-14T01:30:00+05:30");
  });

  it("serializeJsonLd escapes < so data can't close the script tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("<");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
});

describe("venue JSON-LD", () => {
  it("parses opening hours from the label, or leaves them out", () => {
    expect(openingHoursFromLabel("6 AM – 11 PM")).toMatchObject({ opens: "06:00", closes: "23:00" });
    expect(openingHoursFromLabel("12 AM – 12 AM")).toMatchObject({ opens: "00:00", closes: "23:59" });
    expect(openingHoursFromLabel("6 AM – 2 AM")).toMatchObject({ opens: "06:00", closes: "02:00" });
    expect(openingHoursFromLabel("6 AM – 12 AM")).toMatchObject({ opens: "06:00", closes: "23:59" });
    expect(openingHoursFromLabel("12 PM – 11 PM")).toMatchObject({ opens: "12:00", closes: "23:00" });
    expect(openingHoursFromLabel("6–23")).toBeNull();
    expect(openingHoursFromLabel("Call ahead")).toBeNull();
  });

  it("seeded venue has images, hours from its label and a price range", async () => {
    const d = await getVenueDetail("mumbai", "smash-arena-worli");
    const v = venueJsonLd(d);
    expect(v).toMatchObject({ "@type": "SportsActivityLocation", url: abs(d.card.href), priceRange: `₹${d.priceFrom}+ per hour` });
    if (d.venue.media.length) expect(v.image).toEqual(d.venue.media.map(abs));
    expect(v.openingHoursSpecification).toMatchObject([{ opens: "06:00", closes: "23:00" }]); // "6 AM – 11 PM"
    expect(v).not.toHaveProperty("telephone");
  });
});

describe("seeded data", () => {
  it.each(["mumbai", "pune", "nagpur"])("%s: every live listing, venue and host builds valid JSON-LD", async (city) => {
    const { items } = await searchListings({ city, pageSize: 500 });
    expect(items.length).toBeGreaterThan(0);
    const hosts = new Set<string>();
    for (const card of items) {
      if (card.kind === "venue") {
        const d = await getVenueDetail(city, card.slug);
        hosts.add(d.host.slug);
        expect(() => serializeJsonLd(venueJsonLd(d))).not.toThrow();
        continue;
      }
      const d = await getListingDetail(city, card.slug);
      hosts.add(d.host.slug);
      const events = eventJsonLd(d) as Ev[];
      expect(events.length).toBe(Math.min(d.sessions.length, MAX_EVENT_OCCURRENCES));
      for (const e of events) {
        expect(e.startDate).toMatch(IST);
        expect(e.endDate).toMatch(IST);
        for (const o of e.offers ?? []) {
          expect(o.validFrom).toMatch(IST);
          expect(o.priceCurrency).toBe("INR");
        }
        if (d.template.bookingMode !== "none" && d.ticketTypes.length) expect(e.offers?.length).toBeGreaterThan(0);
        if (d.card.priceFrom === null) expect(e.offers?.every((o) => o.price === 0)).toBe(true);
      }
    }
    for (const slug of hosts) {
      const p = await getHostProfile(slug);
      expect(() => serializeJsonLd(hostJsonLd(p))).not.toThrow();
    }
  });
});
