/**
 * JSON-LD for brands and places, linked by `@id`:
 *   - a brand is an Organization at `<site>/b/<slug>#org`, with `subOrganization` → its places;
 *   - a place is its schema.org type (Restaurant, CafeOrCoffeeShop…) at `<site>/<city>/p/<slug>#place`,
 *     with `parentOrganization` → the brand and `event` → its upcoming events (brief);
 *   - event JSON-LD (`eventJsonLd` in ./seo) points its organizer at the brand's `#org`.
 *
 * No aggregateRating: we have no first-party reviews, and Google ratings may never go in our schema.
 * Pure: no database or server-only imports.
 */
import type { City, ListingCard, OpeningHours, Place, PublicBrand } from "@/contracts";
import { PLACE_TYPES, type PlaceType } from "@/lib/places";
import { abs, brandOrgId, brandPath, istISO } from "@/lib/seo";

export { brandOrgId, brandPath };

type Json = Record<string, unknown>;
const SCHEMA = "https://schema.org/";

// ---------------------------------------------------------------------------
// Paths and ids
// ---------------------------------------------------------------------------

export const brandCityPath = (brandSlug: string, citySlug: string) => `/b/${brandSlug}/${citySlug}`;
export const placePath = (citySlug: string, slug: string) => `/${citySlug}/p/${slug}`;
export const placesIndexPath = (citySlug: string) => `/${citySlug}/places`;

/** `@id` of a place node. */
export const placeNodeId = (citySlug: string, slug: string) => `${abs(placePath(citySlug, slug))}#place`;

// ---------------------------------------------------------------------------
// Small helpers (also used by the pages)
// ---------------------------------------------------------------------------

/** A place's media entry as a site path or URL (ids are served at `/media/<id>`). */
export function placeMediaUrl(m: string) {
  return /^https?:\/\//.test(m) || m.startsWith("/") ? m : `/media/${m}`;
}

export const instagramUrl = (handle: string | null | undefined) => (handle ? `https://www.instagram.com/${handle.replace(/^@/, "").replace(/\/+$/, "")}` : null);

/** A social profile from a handle ("@name", "name") or a pasted URL, or null. */
export function socialUrl(kind: "youtube" | "facebook" | "x", value: string | null | undefined) {
  const v = value?.trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v) || /^(www\.)?(youtube\.com|youtu\.be|facebook\.com|fb\.com|x\.com|twitter\.com)\//i.test(v)) return websiteUrl(v);
  const h = v.replace(/^@/, "").replace(/\/+$/, "");
  if (!/^[\w.-]{1,100}$/.test(h)) return null;
  return kind === "youtube" ? `https://www.youtube.com/@${h}` : kind === "facebook" ? `https://www.facebook.com/${h}` : `https://x.com/${h}`;
}

/** Website as an absolute URL (imported data sometimes drops the scheme), or null. */
export function websiteUrl(site: string | null | undefined) {
  const s = site?.trim();
  if (!s) return null;
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    return new URL(withScheme).toString();
  } catch {
    return null;
  }
}

/**
 * Google Maps link: by Google place id when we have one (opens the exact listing), else by coordinates.
 * https://developers.google.com/maps/documentation/urls/get-started#search-action
 */
export function placeMapUrl(p: Pick<Place, "name" | "address" | "lat" | "lng" | "googlePlaceId">) {
  if (p.googlePlaceId) {
    const q = [p.name, p.address].filter(Boolean).join(", ");
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}&query_place_id=${encodeURIComponent(p.googlePlaceId)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

/** 1–4 → "₹" … "₹₹₹₹". */
export const priceRangeLabel = (n: number | null) => (n ? "₹".repeat(n) : null);

/** Types that are food establishments in schema.org, so `servesCuisine` is valid on them. */
const FOOD_TYPES: ReadonlySet<PlaceType> = new Set<PlaceType>(["restaurant", "cafe", "bar", "pub", "brewery"]);

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/**
 * Weekly hours as OpeningHoursSpecification, one entry per distinct (opens, closes) pair with all its
 * days. 00:00–00:00 (open 24 hours) becomes 00:00–23:59; a close before the open runs past midnight,
 * which Google accepts as-is. Empty list (no regular hours) or unknown → [].
 */
export function openingHoursSpecification(hours: OpeningHours | null): Json[] {
  if (!hours?.length) return [];
  const groups = new Map<string, { opens: string; closes: string; days: Set<number> }>();
  for (const h of hours) {
    const closes = h.opens === "00:00" && h.closes === "00:00" ? "23:59" : h.closes;
    const key = `${h.opens}-${closes}`;
    const g = groups.get(key) ?? { opens: h.opens, closes, days: new Set<number>() };
    g.days.add(h.day);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: [...g.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => `${SCHEMA}${DAYS[d]}`),
    opens: g.opens,
    closes: g.closes,
  }));
}

function postalAddress(p: Pick<Place, "address" | "postcode">, city: Pick<City, "name" | "state">) {
  return {
    "@type": "PostalAddress",
    ...(p.address ? { streetAddress: p.address } : {}),
    ...(p.postcode ? { postalCode: p.postcode } : {}),
    addressLocality: city.name,
    addressRegion: city.state,
    addressCountry: "IN",
  };
}

const nonEmpty = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** A brief Event node for an upcoming listing, placed at `locationId` when known. */
export function briefEvent(card: Pick<ListingCard, "title" | "href" | "startsAt">, locationId?: string): Json {
  return {
    "@type": "Event",
    name: card.title,
    url: abs(card.href),
    ...(card.startsAt ? { startDate: istISO(card.startsAt) } : {}),
    ...(locationId ? { location: { "@id": locationId } } : {}),
  };
}

// ---------------------------------------------------------------------------
// Place
// ---------------------------------------------------------------------------

export interface PlaceJsonLdInput {
  place: Place;
  /** From `placeSchemaType` (PlaceView.schemaType). */
  schemaType: string;
  city: Pick<City, "slug" | "name" | "state">;
  brand: Pick<PublicBrand, "slug" | "name">;
  /** Upcoming events at this place (referenced briefly). */
  events?: Pick<ListingCard, "title" | "href" | "startsAt">[];
}

export function placeJsonLd({ place: p, schemaType, city, brand, events = [] }: PlaceJsonLdInput): Json {
  const url = abs(placePath(city.slug, p.slug));
  const id = `${url}#place`;
  const hours = openingHoursSpecification(p.openingHours);
  const sameAs = nonEmpty([websiteUrl(p.website), instagramUrl(p.instagram)]);
  const price = priceRangeLabel(p.priceRange);
  return {
    "@context": "https://schema.org",
    "@type": schemaType,
    "@id": id,
    name: p.name,
    url,
    ...(p.description ? { description: p.description } : {}),
    address: postalAddress(p, city),
    geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lng },
    ...(p.phone ? { telephone: p.phone } : {}),
    ...(hours.length ? { openingHoursSpecification: hours } : {}),
    ...(price ? { priceRange: price, currenciesAccepted: "INR" } : {}),
    ...(FOOD_TYPES.has(p.type) && p.cuisines.length ? { servesCuisine: p.cuisines } : {}),
    ...(p.media.length ? { image: p.media.map((m) => abs(placeMediaUrl(m))) } : {}),
    hasMap: placeMapUrl(p),
    ...(sameAs.length ? { sameAs } : {}),
    parentOrganization: { "@id": brandOrgId(brand.slug), name: brand.name },
    ...(events.length ? { event: events.map((e) => briefEvent(e, id)) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Brand
// ---------------------------------------------------------------------------

export interface BrandJsonLdInput {
  brand: PublicBrand;
  /** The brand's public places with their city slug (only these are linked as sub-organisations). */
  places: { citySlug: string; slug: string }[];
  /** Live cities the brand is in, for areaServed. */
  cities?: Pick<City, "name">[];
  /** Upcoming events (claimed brands), referenced briefly. */
  events?: Pick<ListingCard, "title" | "href" | "startsAt">[];
}

export function brandJsonLd({ brand, places, cities = [], events = [] }: BrandJsonLdInput): Json {
  const url = abs(brandPath(brand.slug));
  // Only a claimed brand's own profiles are trustworthy enough to assert as the same entity.
  const sameAs = brand.claimed
    ? nonEmpty([instagramUrl(brand.instagram), websiteUrl(brand.website), socialUrl("youtube", brand.links?.youtube), socialUrl("facebook", brand.links?.facebook), socialUrl("x", brand.links?.x)])
    : [];
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${url}#org`,
    name: brand.name,
    url,
    ...(brand.bio ? { description: brand.bio } : {}),
    ...(sameAs.length ? { sameAs } : {}),
    ...(cities.length ? { areaServed: cities.map((c) => ({ "@type": "City", name: c.name })) } : {}),
    ...(places.length ? { subOrganization: places.map((p) => ({ "@id": placeNodeId(p.citySlug, p.slug) })) } : {}),
    ...(events.length ? { event: events.map((e) => briefEvent(e)) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Opening hours for display
// ---------------------------------------------------------------------------

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Display order: Monday first. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

function time12(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${suffix}` : `${h12} ${suffix}`;
}

/**
 * Weekly hours as display rows, consecutive days with the same hours merged:
 * [{ days: "Mon–Fri", hours: "9 AM – 10 PM" }, { days: "Sun", hours: "Closed" }].
 */
export function hoursRows(hours: OpeningHours): { days: string; hours: string }[] {
  const perDay = WEEK.map((d) => {
    const ps = hours.filter((h) => h.day === d).sort((a, b) => a.opens.localeCompare(b.opens));
    if (!ps.length) return "Closed";
    if (ps.length === 1 && ps[0].opens === "00:00" && ps[0].closes === "00:00") return "Open 24 hours";
    return ps.map((p) => `${time12(p.opens)} – ${time12(p.closes)}`).join(", ");
  });
  const rows: { from: number; to: number; hours: string }[] = [];
  perDay.forEach((h, i) => {
    const last = rows[rows.length - 1];
    if (last && last.hours === h && last.to === i - 1) last.to = i;
    else rows.push({ from: i, to: i, hours: h });
  });
  return rows.map((r) => ({
    days: r.from === r.to ? DAY_SHORT[WEEK[r.from]] : r.from === 0 && r.to === 6 ? "Every day" : `${DAY_SHORT[WEEK[r.from]]}–${DAY_SHORT[WEEK[r.to]]}`,
    hours: r.hours,
  }));
}

/** Display label for a type ("Cafe"), for titles. */
export const placeTypeLabel = (type: PlaceType) => PLACE_TYPES[type].label;
