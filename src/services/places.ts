import "server-only";
import type { Area, City, Host, ListingCard, Place, PublicBrand } from "@/contracts";
import { newId } from "@/lib/crypto";
import { placeIndexable, placeSchemaType, placeSlugBase, PLACE_TYPES, uniquePlaceSlug, type PlaceType, type PlaceTypeInfo } from "@/lib/places";
import { repo } from "@/repositories";
import type { BrandSummary } from "@/repositories/types";
import { getHostProfile } from "./discover";
import { notFound } from "./errors";
import { isStandalone } from "./organiser";

/**
 * Read APIs for brands and places (public pages, schema, sitemaps).
 *
 * A brand is a host. Visibility rules:
 *   - a claimed brand is public only when the host is `approved` (as `/h/<slug>` today);
 *   - an unclaimed brand is public unless an admin rejected it (`status = rejected`);
 *   - a place is public when its brand is public, its city is live and it isn't `hidden`.
 * Whether a public place page may be *indexed* is `placeIndexable` (see `@/lib/places`).
 */

export { placeIndexable } from "@/lib/places";

/** A place with what every page around it needs. */
export interface PlaceView {
  place: Place;
  type: PlaceTypeInfo;
  /** schema.org type for this place's JSON-LD (refined from the type, e.g. HinduTemple). */
  schemaType: string;
  area: Area | null;
  brand: PublicBrand;
  /** Index or noindex this place's page (and list it in the sitemap or not). */
  indexable: boolean;
}

type BrandLike = Pick<BrandSummary, "claimed" | "status">;

/** Whether a brand may be shown publicly at all (see the module comment). */
export function brandIsPublic(b: BrandLike): boolean {
  return b.claimed ? b.status === "approved" : b.status !== "rejected";
}

const isClaimed = (h: Host) => h.claimed !== false;

/**
 * Whether someone may claim this brand: an unclaimed brand from imported place data (`claimed = 0`),
 * or an imported host that is "claimed" only in the flag sense (KheloMore venue hosts and CLI-imported
 * organisers are `claimed = 1` so discovery lists their venues and events) but has no account behind
 * it: no `userId` and no members (active or invited). Rejected brands can't be claimed.
 */
export async function brandClaimable(h: Pick<Host, "id" | "claimed" | "userId" | "status">): Promise<boolean> {
  if (h.status === "rejected") return false;
  if (h.claimed === false) return true;
  if (h.userId) return false;
  return (await repo.members.listByHost(h.id)).length === 0;
}

/** The public face of a brand: no contact, KYC or settings. */
export function toPublicBrand(h: Host): PublicBrand {
  return { id: h.id, slug: h.slug, name: h.brandName, claimed: isClaimed(h), cityId: h.cityId, bio: h.bio, instagram: h.instagram, website: h.website, publicPhone: h.publicPhone ?? null, links: h.links ?? null };
}

function view(place: Place, brand: PublicBrand, areas: Area[], now: Date): PlaceView {
  return {
    place,
    type: PLACE_TYPES[place.type],
    schemaType: placeSchemaType(place.type, place.fsqCategories),
    area: areas.find((a) => a.id === place.areaId) ?? null,
    brand,
    indexable: placeIndexable(place, brand, now),
  };
}

async function liveCity(slug: string): Promise<City> {
  const c = await repo.cities.bySlug(slug);
  if (!c || !c.active) throw notFound("City not found");
  return c;
}

async function publicBrand(slug: string): Promise<Host> {
  const h = await repo.hosts.bySlug(slug);
  // Standalone organisers run private events only and have no public page.
  if (!h || isStandalone(h) || !brandIsPublic({ claimed: isClaimed(h), status: h.status })) throw notFound("Brand not found");
  return h;
}

/** Live events and venues of a claimed, approved brand (unclaimed brands can't list anything). */
async function brandCards(h: Host, now: Date): Promise<{ events: ListingCard[]; venues: ListingCard[]; followers: number }> {
  if (!isClaimed(h)) return { events: [], venues: [], followers: (await repo.hosts.followerCounts([h.id])).get(h.id) ?? 0 };
  const p = await getHostProfile(h.slug, now);
  return { events: p.events, venues: p.venues, followers: p.followers };
}

/**
 * One place page: `/<city>/…/<slug>`. Throws 404 when the city isn't live, the place is hidden or its
 * brand isn't public. `otherLocations` = the brand's other public places, in any live city.
 */
export async function placeBySlug(citySlug: string, slug: string, now = new Date()) {
  const city = await liveCity(citySlug);
  const place = await repo.places.bySlug(city.id, slug);
  if (!place || place.status === "hidden") throw notFound("Place not found");
  const host = await repo.hosts.byId(place.hostId);
  if (!host || !brandIsPublic({ claimed: isClaimed(host), status: host.status })) throw notFound("Place not found");
  const brand = toPublicBrand(host);
  const [areas, siblings, cities] = await Promise.all([repo.areas.listByCity(city.id), repo.places.listByHost(host.id), repo.cities.list()]);
  const live = new Map(cities.map((c) => [c.id, c]));
  const otherLocations = siblings
    .filter((p) => p.id !== place.id && live.has(p.cityId))
    .map((p) => ({ place: p, city: live.get(p.cityId)!, indexable: placeIndexable(p, brand, now) }));
  return { city, ...view(place, brand, areas, now), otherLocations, claimable: await brandClaimable(host) };
}
export type PlacePage = Awaited<ReturnType<typeof placeBySlug>>;

/**
 * Public places in a live city, by name, optionally one type and/or one area (by slug). Places of
 * brands that aren't public are left out. Each carries `indexable`.
 */
export async function placesByCity(citySlug: string, opts: { type?: PlaceType; areaSlug?: string } = {}, now = new Date()) {
  const city = await liveCity(citySlug);
  const areas = await repo.areas.listByCity(city.id);
  const area = opts.areaSlug ? areas.find((a) => a.slug === opts.areaSlug) : undefined;
  if (opts.areaSlug && !area) throw notFound("Area not found");
  let places = await repo.places.listByCity(city.id, { type: opts.type });
  if (area) places = places.filter((p) => p.areaId === area.id);
  const brands = new Map((await repo.hosts.brandSummaries([...new Set(places.map((p) => p.hostId))])).map((b) => [b.id, b]));
  const out: PlaceView[] = [];
  for (const p of places) {
    const b = brands.get(p.hostId);
    if (!b || !brandIsPublic(b)) continue;
    // Bio, Instagram and website aren't needed for list cards; the place page loads the full brand.
    out.push(view(p, { id: b.id, slug: b.slug, name: b.brandName, claimed: b.claimed, cityId: b.cityId, bio: "", instagram: null, website: null }, areas, now));
  }
  return { city, area: area ?? null, places: out };
}

/** Count of public places per type in a city (for a city's places index); types with none are omitted. */
export async function placeTypeCounts(citySlug: string, now = new Date()) {
  const { city, places } = await placesByCity(citySlug, {}, now);
  const counts = new Map<PlaceType, { total: number; indexable: number }>();
  for (const v of places) {
    const c = counts.get(v.place.type) ?? { total: 0, indexable: 0 };
    c.total++;
    if (v.indexable) c.indexable++;
    counts.set(v.place.type, c);
  }
  return { city, counts };
}

/**
 * A brand's page: its public places grouped by live city (home city first), plus — for a claimed,
 * approved brand — its upcoming events and venues (the same cards as `/h/<slug>`).
 * `indexable`: claimed brands always; unclaimed ones when at least one of their places is.
 */
export async function brandWithLocations(brandSlug: string, now = new Date()) {
  const host = await publicBrand(brandSlug);
  const brand = toPublicBrand(host);
  const [places, cities, cards] = await Promise.all([repo.places.listByHost(host.id), repo.cities.list(), brandCards(host, now)]);
  const byCity: { city: City; places: PlaceView[] }[] = [];
  for (const city of cities.filter((c) => c.active)) {
    const here = places.filter((p) => p.cityId === city.id);
    if (!here.length) continue;
    const areas = await repo.areas.listByCity(city.id);
    byCity.push({ city, places: here.map((p) => view(p, brand, areas, now)) });
  }
  byCity.sort((a, b) => Number(b.city.id === host.cityId) - Number(a.city.id === host.cityId) || a.city.name.localeCompare(b.city.name));
  const indexable = brand.claimed || byCity.some((c) => c.places.some((v) => v.indexable));
  return { brand, cities: byCity, events: cards.events, venues: cards.venues, followers: cards.followers, indexable };
}
export type BrandPage = Awaited<ReturnType<typeof brandWithLocations>>;

/**
 * A brand in one city: its public places there and its events/venues in that city. Throws 404 when the
 * brand has neither in the city.
 */
export async function brandInCity(brandSlug: string, citySlug: string, now = new Date()) {
  const city = await liveCity(citySlug);
  const host = await publicBrand(brandSlug);
  const brand = toPublicBrand(host);
  const [places, areas, cards] = await Promise.all([repo.places.listByHost(host.id), repo.areas.listByCity(city.id), brandCards(host, now)]);
  const inCity = (c: ListingCard) => c.href.startsWith(`/${city.slug}/`);
  const views = places.filter((p) => p.cityId === city.id).map((p) => view(p, brand, areas, now));
  const events = cards.events.filter(inCity);
  const venues = cards.venues.filter(inCity);
  if (!views.length && !events.length && !venues.length) throw notFound("Brand not found in this city");
  const indexable = brand.claimed || views.some((v) => v.indexable);
  return { brand, city, places: views, events, venues, indexable };
}
export type BrandCityPage = Awaited<ReturnType<typeof brandInCity>>;

/**
 * A free slug in a city for a new place: name + area (`cafe-coffee-day-dharampeth`), with `-2`, `-3`…
 * on a clash. `taken` defaults to the city's existing slugs; pass a set to reserve slugs in bulk.
 */
export async function newPlaceSlug(cityId: string, name: string, areaName?: string | null, taken?: Set<string>) {
  const [used, city] = await Promise.all([taken ?? repo.places.slugsInCity(cityId), repo.cities.byId(cityId)]);
  return uniquePlaceSlug(placeSlugBase(name, areaName, city?.name), (s) => used.has(s));
}

/** New place id. */
export const newPlaceId = () => newId("pl");
