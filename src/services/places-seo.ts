import "server-only";
import type { City, ListingCard } from "@/contracts";
import { distanceKm, isGenericName, normaliseBrandName, PLACE_TYPES, placeTypePath, type PlaceType } from "@/lib/places";
import { rankNearby, rankSimilar } from "@/lib/places-nearby";
import { brandCityPath, brandPath, placeNodeId, placePath, placesIndexPath } from "@/lib/seo-places";
import { repo } from "@/repositories";
import { allCards, getHostProfile, MIN_INDEXABLE } from "./discover";
import { ServiceError } from "./errors";
import { placesByCity, type PlacePage, type PlaceView } from "./places";

/**
 * SEO-side reads for brands and places: the sitemap feed, the indexing gates of the list pages, and
 * the events / venue shown on a place page.
 */

/** A city's place-type list page is indexable when it has at least MIN_INDEXABLE indexable places. */
export const placeTypeListIndexable = (indexableCount: number) => indexableCount >= MIN_INDEXABLE;

/** A brand-in-city page exists only for a brand with at least this many places in that city. */
export const BRAND_CITY_MIN_PLACES = 2;

/**
 * For sitemap.ts: every brand/place page that may be indexed —
 *   - place pages (`/<city>/p/<slug>`) that pass `placeIndexable`;
 *   - type lists (`/<city>/places/<type>`) with ≥ MIN_INDEXABLE indexable places, and the city's
 *     places index when at least one of those exists;
 *   - brand pages (`/b/<slug>`) of **unclaimed** brands with an indexable place. Claimed, approved
 *     brands are already in `allIndexablePaths` (discover.ts), so they're left out here to avoid duplicates;
 *   - brand-in-city pages (`/b/<slug>/<city>`) for brands with ≥ 2 places in the city that are
 *     claimed or have an indexable place there.
 */
export async function placesIndexablePaths(now = new Date()): Promise<{ path: string; priority: number; lastModified?: string }[]> {
  const out: { path: string; priority: number; lastModified?: string }[] = [];
  const later = (a: string | undefined, b: string) => (!a || new Date(b) > new Date(a) ? b : a);
  const brandOk = new Map<string, { slug: string; claimed: boolean; indexable: boolean; at?: string }>();
  for (const city of (await repo.cities.list()).filter((c) => c.active)) {
    const { places } = await placesByCity(city.slug, {}, now);
    const perType = new Map<PlaceType, { n: number; at?: string }>();
    const perBrand = new Map<string, { slug: string; claimed: boolean; n: number; indexable: boolean; at?: string }>();
    for (const v of places) {
      const at = v.place.updatedAt;
      if (v.indexable) {
        out.push({ path: placePath(city.slug, v.place.slug), priority: 0.5, lastModified: at });
        const t = perType.get(v.place.type) ?? { n: 0 };
        t.n++;
        t.at = later(t.at, at);
        perType.set(v.place.type, t);
      }
      const b = perBrand.get(v.brand.id) ?? { slug: v.brand.slug, claimed: v.brand.claimed, n: 0, indexable: false };
      b.n++;
      b.indexable ||= v.indexable;
      b.at = later(b.at, at);
      perBrand.set(v.brand.id, b);
      const g = brandOk.get(v.brand.id) ?? { slug: v.brand.slug, claimed: v.brand.claimed, indexable: false };
      g.indexable ||= v.indexable;
      g.at = later(g.at, at);
      brandOk.set(v.brand.id, g);
    }
    const types = [...perType].filter(([, t]) => placeTypeListIndexable(t.n));
    if (types.length) out.push({ path: placesIndexPath(city.slug), priority: 0.6, lastModified: types.reduce<string | undefined>((a, [, t]) => (t.at ? later(a, t.at) : a), undefined) });
    for (const [type, t] of types) out.push({ path: placeTypePath(city.slug, type), priority: 0.6, lastModified: t.at });
    for (const b of perBrand.values()) {
      if (b.n >= BRAND_CITY_MIN_PLACES && (b.claimed || b.indexable)) out.push({ path: brandCityPath(b.slug, city.slug), priority: 0.5, lastModified: b.at });
    }
  }
  for (const b of brandOk.values()) if (!b.claimed && b.indexable) out.push({ path: brandPath(b.slug), priority: 0.5, lastModified: b.at });
  return out;
}

/** Indexable type-list pages of a city: `type → indexable place count`, only those over the bar. */
export function indexableTypes(counts: Map<PlaceType, { total: number; indexable: number }>): PlaceType[] {
  return (Object.keys(PLACE_TYPES) as PlaceType[]).filter((t) => placeTypeListIndexable(counts.get(t)?.indexable ?? 0));
}

const sameName = (a: string, b: string) => {
  const x = normaliseBrandName(a);
  return !isGenericName(x) && x === normaliseBrandName(b);
};

/** How close an event's coordinates must be to a place (of the event's own host) to count as "at" it. */
const SAME_SPOT_KM = 0.15;

/**
 * The place node (`<place url>#place`) an event's venue is, or null: one of the listing host's own
 * places in the listing's city, matched by name or by being within ~150 m. One query (the host's places).
 */
export async function placeForListing(l: { hostId: string; cityId: string; venueName: string | null; lat: number | null; lng: number | null }, city: Pick<City, "id" | "slug">) {
  // Private events may have no venue or location yet.
  const { venueName, lat, lng } = l;
  if (!venueName && (lat == null || lng == null)) return null;
  const places = (await repo.places.listByHost(l.hostId)).filter((p) => p.cityId === city.id && p.status !== "hidden");
  const hit =
    (venueName ? places.find((p) => sameName(p.name, venueName)) : undefined) ??
    (lat != null && lng != null ? places.find((p) => distanceKm(p, { lat, lng }) <= SAME_SPOT_KM) : undefined);
  return hit ? placeNodeId(city.slug, hit.slug) : null;
}

/**
 * What a place page shows besides the place itself:
 *   - `events`: upcoming events at this place (any host, venue name matches) and, for a claimed brand,
 *     the brand's other upcoming events in this city, soonest first;
 *   - `atPlace`: ids of those events that are at this place (for the JSON-LD `event` list);
 *   - `venue`: the bookable sports venue this place is (`place.venueId`), when it's live.
 */
export async function placeActivity(page: Pick<PlacePage, "city" | "place" | "brand">, now = new Date()) {
  const { city, place, brand } = page;
  const { entries } = await allCards(city, now);
  const cards = entries.map((e) => e.card);
  const atPlace = cards.filter((c) => c.kind === "event" && sameName(c.venueName, place.name));
  let byBrand: ListingCard[] = [];
  if (brand.claimed) {
    try {
      byBrand = (await getHostProfile(brand.slug, now)).events.filter((c) => c.href.startsWith(`/${city.slug}/`));
    } catch (e) {
      if (!(e instanceof ServiceError && e.status === 404)) throw e;
    }
  }
  const seen = new Set<string>();
  const events = [...atPlace, ...byBrand]
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  const venue = place.venueId ? (cards.find((c) => c.kind === "venue" && c.id === place.venueId) ?? null) : null;
  return { events, atPlace: new Set(atPlace.map((c) => c.id)), venue };
}

/** Areas present in a list of places, with counts, by name (for a type page's area filter). */
export function areaFacets(places: PlaceView[]) {
  const m = new Map<string, { slug: string; name: string; count: number }>();
  for (const v of places) {
    if (!v.area) continue;
    const a = m.get(v.area.id) ?? { slug: v.area.slug, name: v.area.name, count: 0 };
    a.count++;
    m.set(v.area.id, a);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** A place shown in a list on another place's page. */
export interface NeighbourPlace {
  view: PlaceView;
  citySlug: string;
  /** Distance from the page's place, km (null when it is in another city). */
  km: number | null;
  /** Cuisines shared with the page's place. */
  shared: string[];
}

/**
 * The place lists on a place page:
 * - `picks`: the admin's curated recommendations (editorial.picks), in their order, public ones only.
 * - `similar`: same-type places nearby, ranked by shared cuisine, area and distance (see rankSimilar).
 * - `nearby`: other types within walking distance, mixed (see rankNearby).
 * Each list leaves out places already in an earlier one, and the place's own brand.
 */
export async function placeNeighbours(page: Pick<PlacePage, "city" | "place">, now = new Date()) {
  const { city, place } = page;
  const { places } = await placesByCity(city.slug, {}, now);
  const byId = new Map(places.map((v) => [v.place.id, v]));

  const picks: NeighbourPlace[] = [];
  for (const id of place.editorial?.picks ?? []) {
    if (id === place.id) continue;
    const here = byId.get(id);
    if (here) {
      picks.push({ view: here, citySlug: city.slug, km: distanceKm(place, here.place), shared: [] });
      continue;
    }
    // A pick in another live city.
    const other = await repo.places.byId(id);
    if (!other || other.status === "hidden" || other.cityId === city.id) continue;
    const otherCity = await repo.cities.byId(other.cityId);
    if (!otherCity?.active) continue;
    const v = (await placesByCity(otherCity.slug, { type: other.type }, now)).places.find((x) => x.place.id === id);
    if (v) picks.push({ view: v, citySlug: otherCity.slug, km: null, shared: [] });
  }

  const taken = new Set(picks.map((p) => p.view.place.id));
  const candidates = places.map((v) => ({ ...v.place, view: v }));
  const similar: NeighbourPlace[] = rankSimilar(place, candidates, { exclude: taken }).map((r) => ({ view: r.item.view, citySlug: city.slug, km: r.km, shared: r.shared }));
  for (const s of similar) taken.add(s.view.place.id);
  const nearby: NeighbourPlace[] = rankNearby(place, candidates, { exclude: taken }).map((r) => ({ view: r.item.view, citySlug: city.slug, km: r.km, shared: [] }));
  return { picks, similar, nearby };
}

/** Theme bands on a city's places index; every type is in exactly one. */
export const PLACE_TYPE_GROUPS: { id: string; title: string; blurb: string; types: PlaceType[] }[] = [
  { id: "eat-drink", title: "Eat & drink", blurb: "Restaurants, cafes and where to go after dark", types: ["restaurant", "cafe", "bar", "pub", "brewery", "nightclub"] },
  { id: "culture", title: "Culture & sights", blurb: "Museums, galleries, stages, screens and landmarks", types: ["museum", "gallery", "theatre", "cinema", "attraction", "temple"] },
  { id: "outdoors", title: "Outdoors", blurb: "Green spaces and water", types: ["park", "lake"] },
  { id: "active", title: "Play & shop", blurb: "Gyms, courts and malls", types: ["gym", "sports", "mall"] },
  { id: "stay", title: "Stay & celebrate", blurb: "Hotels and venues for your next occasion", types: ["hotel", "banquet", "event-space"] },
];

/**
 * Everything a city's places index shows: counts by type (for themed bands), neighbourhoods with their
 * top types, places with curated content (editorial or photos), and a few upcoming events.
 */
export async function placesHub(citySlug: string, now = new Date()) {
  const { city, places } = await placesByCity(citySlug, {}, now);
  const counts = new Map<PlaceType, { total: number; indexable: number }>();
  const areas = new Map<string, { slug: string; name: string; total: number; types: Map<PlaceType, number> }>();
  for (const v of places) {
    const c = counts.get(v.place.type) ?? { total: 0, indexable: 0 };
    c.total++;
    if (v.indexable) c.indexable++;
    counts.set(v.place.type, c);
    if (v.area) {
      const a = areas.get(v.area.id) ?? { slug: v.area.slug, name: v.area.name, total: 0, types: new Map() };
      a.total++;
      a.types.set(v.place.type, (a.types.get(v.place.type) ?? 0) + 1);
      areas.set(v.area.id, a);
    }
  }
  const neighbourhoods = [...areas.values()]
    .filter((a) => a.total >= 3)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, 12)
    .map((a) => ({
      slug: a.slug,
      name: a.name,
      total: a.total,
      top: [...a.types.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([type, count]) => ({ type, count })),
    }));
  const score = (v: PlaceView) => (v.place.editorial ? 2 : 0) + (v.place.media.length ? 1 : 0);
  const curated = places.filter((v) => score(v) > 0).sort((a, b) => score(b) - score(a) || a.place.name.localeCompare(b.place.name)).slice(0, 6);
  const { entries } = await allCards(city, now);
  const events = entries
    .map((e) => e.card)
    .filter((c) => c.kind === "event" && c.startsAt)
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""))
    .slice(0, 3);
  return { city, counts, total: places.length, neighbourhoods, curated, events };
}
