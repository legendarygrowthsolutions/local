import "server-only";
import type { Category, City, Guide, GuideInput, GuideItem, GuideStatus, ListingCard, User } from "@/contracts";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { allCards } from "./discover";
import { badRequest, conflict, forbidden, notFound } from "./errors";
import { storeImages } from "./media";

/**
 * City guides: editor-written pages ("Top 15 things to do in Nagpur") around an ordered list of
 * listings, venues and free-form places. Listing and venue items render live from the catalogue
 * (an ended or unlisted one quietly drops out), and a rail of upcoming events related to the items
 * keeps the page fresher than a static listicle.
 *
 * Writes are superadmin-only (checked here as well as in the API routes).
 */

/** A guide is only worth indexing with at least this many items showing (same bar as listing pages). */
export const MIN_GUIDE_ITEMS = 5;
const RAIL_SIZE = 10;

const mediaUrl = (id: string | null) => (id ? `/media/${id}` : null);
const mediaIdOf = (url: string) => url.replace(/^\/media\//, "");

function assertAdmin(actor: Pick<User, "role">) {
  if (actor.role !== "admin") throw forbidden("Superadmins only");
}

export function guidePath(citySlug: string, slug: string) {
  return `/${citySlug}/guide/${slug}`;
}

// ---------------------------------------------------------------------------
// Superadmin: write
// ---------------------------------------------------------------------------

/** Store a cover/item image (new upload or existing `/media/<id>`) and return its media id. */
async function imageId(ownerId: string, src: string | null | undefined): Promise<string | null> {
  if (!src) return null;
  const [url] = await storeImages(ownerId, [src]);
  return mediaIdOf(url);
}

async function validateAndBuildItems(actor: User, input: GuideInput, guideId: string, city: City): Promise<GuideItem[]> {
  const areas = await repo.areas.listByCity(city.id);
  const seen = new Set<string>();
  const out: GuideItem[] = [];
  for (const [i, it] of input.items.entries()) {
    const n = i + 1;
    const base: GuideItem = {
      id: newId("gi"),
      guideId,
      position: n,
      kind: it.kind,
      listingId: null,
      venueId: null,
      name: null,
      areaId: null,
      address: null,
      lat: null,
      lng: null,
      mapsUrl: null,
      blurb: it.blurb,
      imageMediaId: null,
    };
    if (it.kind === "listing") {
      const l = await repo.listings.byId(it.listingId);
      if (!l || l.cityId !== city.id) throw badRequest(`Item ${n}: that listing isn't in ${city.name}`, "guide_item_city");
      if (l.visibility !== "public") throw badRequest(`Item ${n}: ${l.title} is a private event and can't go on a public list`, "guide_item_private");
      if (seen.has(l.id)) throw badRequest(`Item ${n}: ${l.title} is already on the list`, "guide_item_duplicate");
      seen.add(l.id);
      out.push({ ...base, listingId: l.id });
    } else if (it.kind === "venue") {
      const v = await repo.venues.byId(it.venueId);
      if (!v || v.cityId !== city.id) throw badRequest(`Item ${n}: that venue isn't in ${city.name}`, "guide_item_city");
      if (seen.has(v.id)) throw badRequest(`Item ${n}: ${v.name} is already on the list`, "guide_item_duplicate");
      seen.add(v.id);
      out.push({ ...base, venueId: v.id });
    } else {
      if (it.areaId && !areas.some((a) => a.id === it.areaId)) throw badRequest(`Item ${n}: pick an area in ${city.name}`, "guide_item_area");
      out.push({
        ...base,
        name: it.name,
        areaId: it.areaId ?? null,
        address: it.address || null,
        lat: it.lat ?? null,
        lng: it.lng ?? null,
        mapsUrl: it.mapsUrl || null,
        imageMediaId: await imageId(actor.id, it.image),
      });
    }
  }
  return out;
}

/** Create (no id) or update a guide. Status is left alone; publish with `setGuideStatus`. */
export async function saveGuide(actor: User, input: GuideInput, id?: string, now = new Date()): Promise<Guide> {
  assertAdmin(actor);
  const existing = id ? await repo.guides.byId(id) : null;
  if (id && !existing) throw notFound("Guide not found");
  const city = await repo.cities.byId(input.cityId);
  if (!city) throw badRequest("Pick a valid city", "guide_city");
  if (input.categoryId) {
    const cat = (await repo.categories.list()).find((c) => c.id === input.categoryId);
    if (!cat || cat.parentId !== null) throw badRequest("Pick a top-level category, or none", "guide_category");
  }
  const clash = await repo.guides.bySlug(city.id, input.slug);
  if (clash && clash.id !== id) throw conflict(`Another ${city.name} guide already uses /${input.slug}`, "guide_slug_taken");

  const guideId = id ?? newId("guide");
  const items = await validateAndBuildItems(actor, input, guideId, city);
  const coverMediaId = await imageId(actor.id, input.cover);
  const at = now.toISOString();
  const fields = {
    cityId: city.id,
    slug: input.slug,
    title: input.title,
    intro: input.intro,
    categoryId: input.categoryId,
    authorName: input.authorName,
    coverMediaId,
    faq: input.faq,
    updatedAt: at,
  };
  if (existing) return (await repo.guides.update(existing.id, fields, items))!;
  return repo.guides.insert({ id: guideId, ...fields, status: "draft", publishedAt: null, createdAt: at, items });
}

export async function setGuideStatus(actor: User, id: string, status: GuideStatus, now = new Date()): Promise<Guide> {
  assertAdmin(actor);
  const g = await repo.guides.byId(id);
  if (!g) throw notFound("Guide not found");
  if (status === g.status) return g;
  if (status === "published" && g.items.length === 0) throw badRequest("Add at least one item before publishing", "guide_empty");
  const at = now.toISOString();
  return (await repo.guides.update(id, status === "published" ? { status, publishedAt: g.publishedAt ?? at, updatedAt: at } : { status }))!;
}

export async function deleteGuide(actor: User, id: string) {
  assertAdmin(actor);
  if (!(await repo.guides.byId(id))) throw notFound("Guide not found");
  await repo.guides.remove(id);
}

// ---------------------------------------------------------------------------
// Superadmin: read
// ---------------------------------------------------------------------------

export async function listGuidesAdmin() {
  const [guides, cities] = await Promise.all([repo.guides.list(), repo.cities.listAll()]);
  return guides.map((g) => {
    const city = cities.find((c) => c.id === g.cityId);
    return {
      id: g.id,
      title: g.title,
      slug: g.slug,
      cityName: city?.name ?? "Unknown city",
      status: g.status,
      items: g.items.length,
      updatedAt: g.updatedAt,
      publicHref: city && g.status === "published" ? guidePath(city.slug, g.slug) : null,
    };
  });
}
export type AdminGuideRow = Awaited<ReturnType<typeof listGuidesAdmin>>[number];

/** A listing or venue the editor can add, as shown in the picker. */
export interface GuideTarget {
  kind: "listing" | "venue";
  id: string;
  title: string;
  sub: string;
  live: boolean;
}

/** The editor's view of a guide: the stored guide plus labels for its listing/venue items. */
export async function getGuideEditor(id: string) {
  const g = await repo.guides.byId(id);
  if (!g) throw notFound("Guide not found");
  const areas = await repo.areas.listByCity(g.cityId);
  const targets: Record<string, GuideTarget> = {};
  for (const it of g.items) {
    if (it.listingId) {
      const l = await repo.listings.byId(it.listingId);
      targets[it.listingId] = l
        ? { kind: "listing", id: l.id, title: l.title, sub: [l.venueName, areas.find((a) => a.id === l.areaId)?.name].filter(Boolean).join(" · "), live: l.status === "live" && l.visibility === "public" }
        : { kind: "listing", id: it.listingId, title: "Removed listing", sub: "", live: false };
    }
    if (it.venueId) {
      const v = await repo.venues.byId(it.venueId);
      targets[it.venueId] = v
        ? { kind: "venue", id: v.id, title: v.name, sub: areas.find((a) => a.id === v.areaId)?.name ?? "", live: v.status === "live" }
        : { kind: "venue", id: it.venueId, title: "Removed venue", sub: "", live: false };
    }
  }
  return { guide: g, targets };
}

/** Live listings and venues in a city matching `q` (title, venue, area), for the item picker. */
export async function searchGuideTargets(cityId: string, q: string, limit = 20): Promise<GuideTarget[]> {
  const [listings, venues, areas] = await Promise.all([repo.listings.listLive(cityId), repo.venues.listLive(cityId), repo.areas.listByCity(cityId)]);
  const area = (id: string) => areas.find((a) => a.id === id)?.name ?? "";
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all: GuideTarget[] = [
    ...listings.map((l) => ({ kind: "listing" as const, id: l.id, title: l.title, sub: [l.venueName, l.areaId ? area(l.areaId) : ""].filter(Boolean).join(" · "), live: true })),
    ...venues.map((v) => ({ kind: "venue" as const, id: v.id, title: v.name, sub: [area(v.areaId), "Venue"].filter(Boolean).join(" · "), live: true })),
  ];
  return all.filter((t) => terms.every((w) => `${t.title} ${t.sub}`.toLowerCase().includes(w))).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

export type ResolvedGuideItem =
  | { kind: "listing" | "venue"; n: number; id: string; blurb: string; name: string; href: string; card: ListingCard }
  | {
      kind: "place";
      n: number;
      id: string;
      blurb: string;
      name: string;
      areaName: string | null;
      address: string | null;
      mapsHref: string;
      image: string | null;
      lat: number | null;
      lng: number | null;
    };

type CityCards = Awaited<ReturnType<typeof allCards>>;

/**
 * What a guide shows publicly, in order and numbered: listing/venue items that are live and on sale
 * right now (an ended event or a suspended host's venue drops out), and every place.
 * The page, its ItemList JSON-LD, the noindex rule and the sitemap all count from this.
 */
function resolveItems(g: Guide, city: City, cards: CityCards): ResolvedGuideItem[] {
  const byId = new Map(cards.entries.map((e) => [e.card.id, e.card]));
  const out: ResolvedGuideItem[] = [];
  for (const it of g.items) {
    if (it.kind === "place") {
      const areaName = it.areaId ? cards.ctx.areas.find((a) => a.id === it.areaId)?.name ?? null : null;
      const query = it.lat != null && it.lng != null ? `${it.lat},${it.lng}` : [it.name, it.address, areaName, city.name].filter(Boolean).join(", ");
      out.push({
        kind: "place",
        n: out.length + 1,
        id: it.id,
        blurb: it.blurb,
        name: it.name ?? "",
        areaName,
        address: it.address,
        mapsHref: it.mapsUrl ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
        image: mediaUrl(it.imageMediaId),
        lat: it.lat,
        lng: it.lng,
      });
      continue;
    }
    const card = byId.get((it.kind === "listing" ? it.listingId : it.venueId) ?? "");
    if (!card || card.kind !== (it.kind === "listing" ? "event" : "venue")) continue;
    out.push({ kind: it.kind, n: out.length + 1, id: it.id, blurb: it.blurb, name: card.title, href: card.href, card });
  }
  return out;
}

/**
 * Upcoming events related to the guide, soonest first: first those run by the same host or at the
 * same venue as an item, then (if there's room) others in the guide's category. Items themselves
 * are left out.
 */
async function relatedEvents(g: Guide, city: City, cards: CityCards, category: Category | null): Promise<ListingCard[]> {
  const [listings, venues] = await Promise.all([repo.listings.listLive(city.id), repo.venues.listLive(city.id)]);
  const listingById = new Map(listings.map((l) => [l.id, l]));
  const hosts = new Set<string>();
  const places = new Set<string>();
  const norm = (s: string) => s.trim().toLowerCase();
  for (const it of g.items) {
    const l = it.listingId ? listingById.get(it.listingId) : undefined;
    if (l) {
      hosts.add(l.hostId);
      if (l.venueName) places.add(norm(l.venueName));
    }
    const v = it.venueId ? venues.find((x) => x.id === it.venueId) : undefined;
    if (v) {
      hosts.add(v.hostId);
      places.add(norm(v.name));
    }
    if (it.kind === "place" && it.name) places.add(norm(it.name));
  }
  const inGuide = new Set(g.items.flatMap((it) => [it.listingId, it.venueId]).filter(Boolean));
  const scored: { card: ListingCard; rank: number }[] = [];
  for (const { card } of cards.entries) {
    if (card.kind !== "event" || inGuide.has(card.id)) continue;
    const l = listingById.get(card.id);
    const near = !!l && (hosts.has(l.hostId) || (!!l.venueName && places.has(norm(l.venueName))));
    const sameCategory = !!category && card.categorySlug === category.slug;
    if (near || sameCategory) scored.push({ card, rank: near ? 0 : 1 });
  }
  scored.sort((a, b) => a.rank - b.rank || (a.card.startsAt ?? "").localeCompare(b.card.startsAt ?? ""));
  return scored.slice(0, RAIL_SIZE).map((s) => s.card);
}

async function activeCity(citySlug: string) {
  const city = await repo.cities.bySlug(citySlug);
  if (!city || !city.active) throw notFound("City not found");
  return city;
}

/** A published guide page. Drafts, unknown slugs and hidden cities are 404s. */
export async function getPublicGuide(citySlug: string, slug: string, now = new Date()) {
  const city = await activeCity(citySlug);
  const guide = await repo.guides.bySlug(city.id, slug);
  if (!guide || guide.status !== "published") throw notFound("Guide not found");
  const cards = await allCards(city, now);
  const category = guide.categoryId ? cards.ctx.categories.find((c) => c.id === guide.categoryId) ?? null : null;
  const items = resolveItems(guide, city, cards);
  const related = await relatedEvents(guide, city, cards, category);
  const cover = mediaUrl(guide.coverMediaId) ?? items.map((it) => (it.kind === "place" ? it.image : it.card.media[0] ?? null)).find((x) => !!x) ?? null;
  return {
    city,
    guide,
    category,
    items,
    related,
    cover,
    path: guidePath(city.slug, guide.slug),
    indexable: items.length >= MIN_GUIDE_ITEMS,
  };
}
export type PublicGuide = Awaited<ReturnType<typeof getPublicGuide>>;

/** Published guides in a city for the /[city]/guides index, most recently updated first. */
export async function listCityGuides(citySlug: string, now = new Date()) {
  const city = await activeCity(citySlug);
  const guides = await repo.guides.list({ cityId: city.id, status: "published" });
  const cards = guides.length ? await allCards(city, now) : null;
  const rows = guides.map((g) => {
    const items = cards ? resolveItems(g, city, cards) : [];
    const cover = mediaUrl(g.coverMediaId) ?? items.map((it) => (it.kind === "place" ? it.image : it.card.media[0] ?? null)).find((x) => !!x) ?? null;
    return {
      id: g.id,
      title: g.title,
      intro: g.intro,
      authorName: g.authorName,
      updatedAt: g.updatedAt,
      href: guidePath(city.slug, g.slug),
      items: items.length,
      cover,
      indexable: items.length >= MIN_GUIDE_ITEMS,
    };
  });
  return { city, guides: rows };
}

/**
 * For sitemap.ts: published guides with at least MIN_GUIDE_ITEMS items showing, in active cities,
 * plus each such city's /guides index.
 */
export async function guideIndexablePaths(now = new Date()): Promise<{ path: string; priority: number; lastModified?: string }[]> {
  const out: { path: string; priority: number; lastModified?: string }[] = [];
  for (const city of await repo.cities.list()) {
    if (!city.active) continue;
    const guides = await repo.guides.list({ cityId: city.id, status: "published" });
    if (!guides.length) continue;
    const cards = await allCards(city, now);
    const ok = guides.filter((g) => resolveItems(g, city, cards).length >= MIN_GUIDE_ITEMS);
    if (!ok.length) continue;
    out.push({ path: `/${city.slug}/guides`, priority: 0.6, lastModified: ok.map((g) => g.updatedAt).sort().at(-1) });
    for (const g of ok) out.push({ path: guidePath(city.slug, g.slug), priority: 0.7, lastModified: g.updatedAt });
  }
  return out;
}
