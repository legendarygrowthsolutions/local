import type { HostProfile, ListingDetail, VenueDetail } from "@/contracts";
import { venueTba } from "@/lib/source-terms";
import { fromISO, toISO } from "@/lib/time";
import { SITE_NAME, SITE_URL } from "@/lib/utils";

type Json = Record<string, unknown>;

/** JSON for a `<script type="application/ld+json">`: `<` is escaped so data can never close the tag. */
export function serializeJsonLd(data: Json | Json[]) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}

export const abs = (path: string) => new URL(path, SITE_URL).toString();

/** Any ISO timestamp as ISO 8601 in IST, e.g. 2026-11-13T19:00:00+05:30 (UTC `Z` stamps included). */
export function istISO(iso: string) {
  const { ymd, mins } = fromISO(iso);
  return toISO(ymd, mins);
}

export function breadcrumbs(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: abs(it.path) })),
  };
}

/** A brand's (host's) public page. `/h/<slug>` permanently redirects here. */
export const brandPath = (slug: string) => `/b/${slug}`;
/** `@id` of a brand's Organization node: organizer of its events, parent of its places. */
export const brandOrgId = (slug: string) => `${abs(brandPath(slug))}#org`;

export function organization() {
  return { "@context": "https://schema.org", "@type": "Organization", name: SITE_NAME, url: SITE_URL };
}

const SCHEMA = "https://schema.org/";
/** Google Event rich results: one Event per occurrence, capped so a daily-entry listing doesn't emit hundreds. */
export const MAX_EVENT_OCCURRENCES = 20;

const images = (media: string[]) => (media.length ? { image: media.map(abs) } : {});

function instagramUrl(handle: string | null) {
  return handle ? `https://www.instagram.com/${handle.replace(/^@/, "")}` : null;
}

function hostSameAs(host: { instagram: string | null; website: string | null }) {
  const sameAs = [instagramUrl(host.instagram), host.website].filter((x): x is string => !!x);
  return sameAs.length ? { sameAs } : {};
}

/**
 * Event JSON-LD for a listing: one Event per upcoming session (soonest first, at most
 * MAX_EVENT_OCCURRENCES), each with its own dates and offers. A single-date listing gives one Event.
 *
 * Status is always EventScheduled: the data model has no listing- or session-level cancel,
 * postpone or reschedule (those exist per booking only), and non-live listings 404.
 */
export function eventJsonLd(d: ListingDetail, opts: { placeId?: string | null } = {}): Json[] {
  const { listing, host, city, template } = d;
  const url = abs(d.card.href);
  const free = d.card.priceFrom === null;
  const noBooking = template.bookingMode === "none";
  const validFrom = istISO(listing.createdAt);
  // Venue not announced yet: only the city is known, so no placeholder name, address or map point is published.
  const tba = venueTba(listing.venueName);
  const area = { addressLocality: city.name, addressRegion: city.state, addressCountry: "IN" };
  const location = tba ? { "@type": "Place", name: city.name, address: { "@type": "PostalAddress", ...area } } : {
    "@type": "Place",
    // The place page's node, when the listing's venue is one of our places (see `placeForListing`).
    ...(opts.placeId ? { "@id": opts.placeId } : {}),
    name: listing.venueName,
    address: { "@type": "PostalAddress", streetAddress: listing.address, ...area },
    geo: { "@type": "GeoCoordinates", latitude: listing.lat, longitude: listing.lng },
  };
  const organizer = { "@type": "Organization", "@id": brandOrgId(host.slug), name: host.brandName, url: abs(brandPath(host.slug)), ...hostSameAs(host) };
  const description = listing.description.trim() || listing.summary;

  return d.sessions.slice(0, MAX_EVENT_OCCURRENCES).map((s) => {
    // Day/session tickets for this occurrence, plus passes (a pass also admits to this occurrence).
    // Tickets sold only at the venue can't be bought at `url`, so they aren't offered here.
    const tickets = d.ticketTypes.filter((t) => (t.sessionId === null || t.sessionId === s.id) && t.channel !== "counter");
    let offers: Json[];
    if (noBooking) {
      // Info-only listings: no booking, sessions carry capacity 0. Entry is open (and free when no tickets are priced).
      // Priced info-only listings still advertise their "from" price, which Google needs for an offer.
      offers = [{ "@type": "Offer", price: d.card.priceFrom ?? 0, priceCurrency: "INR", availability: `${SCHEMA}InStock`, validFrom, url }];
    } else if (tickets.length) {
      offers = tickets.map((t) => {
        const left = t.isPass ? t.remaining : Math.min(t.remaining, s.remaining);
        return {
          "@type": "Offer",
          name: t.name,
          price: t.price,
          priceCurrency: "INR",
          availability: `${SCHEMA}${left > 0 ? "InStock" : "SoldOut"}`,
          validFrom,
          url,
        };
      });
    } else {
      offers = [{ "@type": "Offer", price: d.card.priceFrom ?? 0, priceCurrency: "INR", availability: `${SCHEMA}${s.remaining > 0 ? "InStock" : "SoldOut"}`, validFrom, url }];
    }
    return {
      "@context": "https://schema.org",
      "@type": "Event",
      "@id": `${url}#${s.id}`,
      name: listing.title,
      description,
      startDate: istISO(s.startsAt),
      endDate: istISO(s.endsAt),
      eventStatus: `${SCHEMA}EventScheduled`,
      eventAttendanceMode: `${SCHEMA}OfflineEventAttendanceMode`,
      location,
      // Google asks for several shapes: the poster is usually tall, the page's share image is wide (1200×630).
      ...(listing.media.length ? { image: [...listing.media.map(abs), `${url}/opengraph-image`] } : {}),
      organizer,
      isAccessibleForFree: free,
      ...(offers.length ? { offers } : {}),
      url,
    };
  });
}

const HOURS = /^(\d{1,2}) (AM|PM)\s*[–-]\s*(\d{1,2}) (AM|PM)$/;
const hhmm = (h: number, ampm: string) => `${String((h % 12) + (ampm === "PM" ? 12 : 0)).padStart(2, "0")}:00`;

/**
 * Parse a venue's `hoursLabel` ("6 AM – 11 PM") into daily opening hours. Returns null for
 * anything else, so we never publish made-up hours. "12 AM – 12 AM" means open round the clock.
 */
export function openingHoursFromLabel(label: string) {
  const m = HOURS.exec(label.trim());
  if (!m) return null;
  const [opens, closes] = [hhmm(Number(m[1]), m[2]), hhmm(Number(m[3]), m[4])];
  if (Number(m[1]) > 12 || Number(m[3]) > 12 || Number(m[1]) < 1 || Number(m[3]) < 1) return null;
  return {
    "@type": "OpeningHoursSpecification",
    dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((x) => `${SCHEMA}${x}`),
    opens,
    closes: opens === closes || closes === "00:00" ? "23:59" : closes,
  };
}

export function venueJsonLd(d: VenueDetail) {
  const hours = openingHoursFromLabel(d.venue.hoursLabel);
  return {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    "@id": abs(d.card.href),
    name: d.venue.name,
    description: d.venue.summary,
    ...images(d.venue.media),
    address: { "@type": "PostalAddress", streetAddress: d.venue.address, addressLocality: d.city.name, addressRegion: d.city.state, addressCountry: "IN" },
    geo: { "@type": "GeoCoordinates", latitude: d.venue.lat, longitude: d.venue.lng },
    ...(hours ? { openingHoursSpecification: [hours] } : {}),
    ...(d.priceFrom > 0 ? { priceRange: `₹${d.priceFrom}+ per hour`, currenciesAccepted: "INR" } : {}),
    amenityFeature: d.venue.amenities.map((a) => ({ "@type": "LocationFeatureSpecification", name: a, value: true })),
    // The host's profiles describe this place only when the host is the venue itself.
    ...(d.host.type === "venue" ? hostSameAs(d.host) : {}),
    url: abs(d.card.href),
  };
}

/** A host's profile as an Organization (same `@id` as its events' organizer). Brand pages use `brandJsonLd` in ./seo-places. */
export function hostJsonLd(p: HostProfile) {
  const url = abs(brandPath(p.host.slug));
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": brandOrgId(p.host.slug),
    name: p.host.brandName,
    description: p.host.bio,
    url,
    ...hostSameAs(p.host),
    ...(p.cities[0] ? { address: { "@type": "PostalAddress", addressLocality: p.cities[0].name, addressRegion: p.cities[0].state, addressCountry: "IN" } } : {}),
    ...(p.cities.length ? { areaServed: p.cities.map((c) => ({ "@type": "City", name: c.name })) } : {}),
  };
}
