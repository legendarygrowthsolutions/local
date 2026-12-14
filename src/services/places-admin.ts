import "server-only";
import { z } from "zod";
import type { Host, Place, PlaceAdminQuery, PlaceBulkInput } from "@/contracts";
import { editorialIsEmpty, PlacePatchSchema } from "@/contracts";
import { PLACE_TYPES } from "@/lib/places";
import { repo } from "@/repositories";
import type { HostContext } from "./host";
import { assertCan } from "./host-permissions";
import { badRequest, conflict, forbidden, notFound } from "./errors";
import { storeImages } from "./media";

/**
 * Managing places: the admin table (filters, retype, hide, verify, edit, move between brands, merge
 * brands) and the host console's "Locations" (a claimed brand edits its own places).
 */

export const ADMIN_PLACES_PAGE = 50;

/**
 * Edit payload: PlacePatchSchema, with photos as data URLs (new uploads) or `/media/<id>` (kept)
 * instead of bare media ids. Photos are stored and saved as ids, first = cover.
 */
export const PlaceEditSchema = PlacePatchSchema.omit({ media: true }).extend({ photos: z.array(z.string().max(900_000)).max(12).optional() });
export type PlaceEditInput = z.infer<typeof PlaceEditSchema>;

/** What a brand may change on its own places (type, status, map pin and venue link stay with us). */
export const HostPlaceEditSchema = PlaceEditSchema.pick({
  name: true,
  address: true,
  postcode: true,
  phone: true,
  website: true,
  email: true,
  instagram: true,
  openingHours: true,
  priceRange: true,
  cuisines: true,
  tags: true,
  description: true,
  photos: true,
});
export type HostPlaceEditInput = z.infer<typeof HostPlaceEditSchema>;

const mediaIdOf = (url: string) => url.replace(/^\/media\//, "");
const emptyToNull = <T,>(v: T) => (typeof v === "string" && v.trim() === "" ? null : v);

async function toPatch(ownerId: string, input: PlaceEditInput, place: Place): Promise<Partial<Place>> {
  const { photos, ...rest } = input;
  const patch: Partial<Place> = {};
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) (patch as Record<string, unknown>)[k] = emptyToNull(v);
  if (patch.name === null) throw badRequest("A place needs a name");
  if (photos) patch.media = (await storeImages(ownerId, photos.map((p) => (p.startsWith("/media/") || p.startsWith("data:") ? p : `/media/${p}`)))).map(mediaIdOf);
  if (patch.areaId) {
    const area = await repo.areas.byId(patch.areaId);
    if (!area || area.cityId !== place.cityId) throw badRequest("That area isn't in this place's city");
  }
  if (patch.venueId) {
    const v = await repo.venues.byId(patch.venueId);
    if (!v) throw badRequest("No venue with that id");
  }
  if (patch.editorial !== undefined) {
    const e = patch.editorial;
    if (e) {
      const picks: string[] = [];
      for (const id of new Set(e.picks)) {
        if (id === place.id) continue;
        const p = await repo.places.byId(id);
        if (!p) throw badRequest("One of the recommended places no longer exists");
        picks.push(id);
      }
      e.picks = picks;
      e.notes = e.notes?.trim() || null;
      e.picksNote = e.picksNote?.trim() || null;
    }
    patch.editorial = editorialIsEmpty(e) && !e?.picksNote ? null : e;
  }
  return patch;
}

// ---------------------------------------------------------------------------
// Admin table
// ---------------------------------------------------------------------------

export interface AdminPlaceRow {
  place: Place;
  /** Media as public URLs. */
  photos: string[];
  city: { id: string; slug: string; name: string };
  area: string | null;
  brand: { id: string; slug: string; name: string; claimed: boolean; status: Host["status"] } | null;
  /** Other places of the same brand (any city). */
  siblings: number;
  /** The editorial picks, resolved for the editor (missing ones left out). */
  picks: AdminPickRef[];
}

/** A place as the editorial picker shows it. */
export interface AdminPickRef {
  id: string;
  name: string;
  type: string;
  city: string;
  area: string | null;
}

export async function adminPlaces(query: PlaceAdminQuery) {
  const cities = await repo.cities.listAll();
  const city = query.city ? cities.find((c) => c.slug === query.city || c.id === query.city) : undefined;
  if (query.city && !city) throw notFound("City not found");
  const brandHost = query.brand ? await repo.hosts.bySlug(query.brand) : null;
  if (query.brand && !brandHost) throw notFound("Brand not found");
  const page = query.page ?? 1;
  const { total, items } = await repo.places.adminSearch({
    cityId: city?.id,
    type: query.type,
    status: query.status,
    source: query.source,
    claimed: query.claimed ? query.claimed === "yes" : undefined,
    hasGoogleId: query.google ? query.google === "yes" : undefined,
    hostId: brandHost?.id,
    q: query.q || undefined,
    offset: (page - 1) * ADMIN_PLACES_PAGE,
    limit: ADMIN_PLACES_PAGE,
  });
  const brands = new Map((await repo.hosts.brandSummaries([...new Set(items.map((p) => p.hostId))])).map((b) => [b.id, b]));
  const areaNames = new Map<string, string>();
  for (const cityId of new Set(items.map((p) => p.cityId))) for (const a of await repo.areas.listByCity(cityId)) areaNames.set(a.id, a.name);
  const siblingCounts = new Map<string, number>();
  for (const hostId of brands.keys()) siblingCounts.set(hostId, (await repo.places.listByHost(hostId, { includeHidden: true })).length);
  const pickIds = [...new Set(items.flatMap((p) => p.editorial?.picks ?? []))];
  const pickPlaces = new Map((await Promise.all(pickIds.map((id) => repo.places.byId(id)))).filter((p): p is Place => !!p).map((p) => [p.id, p]));
  const loaded = new Set(items.map((p) => p.cityId));
  for (const cityId of new Set([...pickPlaces.values()].map((p) => p.cityId))) {
    if (!loaded.has(cityId)) for (const a of await repo.areas.listByCity(cityId)) areaNames.set(a.id, a.name);
  }
  const pickRef = (p: Place): AdminPickRef => ({
    id: p.id,
    name: p.name,
    type: PLACE_TYPES[p.type]?.label ?? p.type,
    city: cities.find((x) => x.id === p.cityId)?.name ?? "",
    area: p.areaId ? areaNames.get(p.areaId) ?? null : null,
  });
  const rows: AdminPlaceRow[] = items.map((p) => {
    const c = cities.find((x) => x.id === p.cityId);
    const b = brands.get(p.hostId);
    return {
      place: p,
      photos: p.media.map((m) => `/media/${m}`),
      city: { id: p.cityId, slug: c?.slug ?? "", name: c?.name ?? "" },
      area: p.areaId ? areaNames.get(p.areaId) ?? null : null,
      brand: b ? { id: b.id, slug: b.slug, name: b.brandName, claimed: b.claimed, status: b.status } : null,
      siblings: Math.max(0, (siblingCounts.get(p.hostId) ?? 1) - 1),
      picks: (p.editorial?.picks ?? []).map((id) => pickPlaces.get(id)).filter((x): x is Place => !!x).map(pickRef),
    };
  });
  return {
    rows,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / ADMIN_PLACES_PAGE)),
    cities: cities.map((c) => ({ id: c.id, slug: c.slug, name: c.name })),
    brand: brandHost ? { slug: brandHost.slug, name: brandHost.brandName, claimed: brandHost.claimed !== false } : null,
  };
}

/** Admin edit of any field PlacePatchSchema allows (slug and sources never change). */
export async function adminEditPlace(admin: { id: string }, id: string, input: PlaceEditInput, now = new Date()) {
  const place = await repo.places.byId(id);
  if (!place) throw notFound("Place not found");
  const patch = await toPatch(admin.id, input, place);
  return repo.places.update(id, { ...patch, updatedAt: now.toISOString() });
}

/** Hide / unhide / verify / retype several places at once. Returns how many changed. */
export async function bulkPlaces(input: PlaceBulkInput, now = new Date()) {
  const iso = now.toISOString();
  return repo.transaction(async () => {
    let changed = 0;
    for (const id of new Set(input.ids)) {
      const p = await repo.places.byId(id);
      if (!p) continue;
      let patch: Partial<Place> | null = null;
      if (input.action === "hide" && p.status !== "hidden") patch = { status: "hidden" };
      // Unhidden places go back to unverified: someone should look at them again.
      if (input.action === "unhide" && p.status === "hidden") patch = { status: "unverified" };
      if (input.action === "verify" && p.status !== "verified") patch = { status: "verified" };
      if (input.action === "retype" && p.type !== input.type) patch = { type: input.type };
      if (!patch) continue;
      await repo.places.update(id, { ...patch, updatedAt: iso });
      changed++;
    }
    return { changed };
  });
}

/** A brand places can be moved into and stay public: an approved host, or an unclaimed brand that isn't retired. */
const isLiveTarget = (b: { claimed?: boolean; status: Host["status"] }) => (b.claimed === false ? b.status !== "rejected" : b.status === "approved");

/** Move one place to another brand. Its slug (per city) doesn't change. */
export async function movePlace(placeId: string, brandSlug: string, now = new Date()) {
  const place = await repo.places.byId(placeId);
  if (!place) throw notFound("Place not found");
  const to = await repo.hosts.bySlug(brandSlug);
  if (!to) throw notFound("Brand not found");
  if (to.id === place.hostId) throw badRequest("It's already in that brand");
  if (!isLiveTarget(to)) throw badRequest("That brand isn't live (retired, or a host that isn't approved), so the place would disappear. Pick another.");
  return repo.places.update(placeId, { hostId: to.id, updatedAt: now.toISOString() });
}

/**
 * Merge brand `from` into `into`: every place of `from` (hidden ones too) moves to `into`, then `from`
 * is retired (status `rejected`, so it's no longer public; its slug stays reserved). A claimed brand is
 * never retired, so `from` must be unclaimed; two claimed brands can never be merged. Fails while
 * `from` has claims waiting for review.
 */
export async function mergeBrands(fromSlug: string, intoSlug: string, now = new Date()) {
  if (fromSlug === intoSlug) throw badRequest("Pick two different brands");
  const [from, into] = await Promise.all([repo.hosts.bySlug(fromSlug), repo.hosts.bySlug(intoSlug)]);
  if (!from || !into) throw notFound("Brand not found");
  if (from.claimed !== false && into.claimed !== false) throw conflict("Two claimed brands can't be merged");
  if (from.claimed !== false) throw conflict(`${from.brandName} is claimed by a host and can't be retired. Merge the other way round.`);
  if (!isLiveTarget(into)) throw conflict(`${into.brandName} isn't live (retired, or a host that isn't approved). Merge into a live brand.`);
  const open = (await repo.claims.listByHost(from.id)).filter((c) => c.status === "pending" || c.status === "verified");
  if (open.length) throw conflict(`${from.brandName} has ${open.length} claim${open.length === 1 ? "" : "s"} waiting for review. Decide ${open.length === 1 ? "it" : "them"} first.`);
  const iso = now.toISOString();
  return repo.transaction(async () => {
    const places = await repo.places.listByHost(from.id, { includeHidden: true });
    // A claimed brand's places are verified (it answers for them); keep that rule after the move.
    for (const p of places) await repo.places.update(p.id, { hostId: into.id, ...(into.claimed !== false && p.status === "unverified" ? { status: "verified" as const } : {}), updatedAt: iso });
    await repo.hosts.update(from.id, { status: "rejected", reviewNote: `Merged into ${into.slug} on ${iso.slice(0, 10)}` });
    return { moved: places.length, into: { slug: into.slug, name: into.brandName } };
  });
}

/** Brands for the move / merge pickers: name or slug contains `q`. Retired brands are left out. */
export async function searchBrands(q: string, limit = 20) {
  const needle = q.trim().toLowerCase();
  if (needle.length < 2) return [];
  return (await repo.hosts.brandSummaries())
    .filter((b) => isLiveTarget(b) && (b.brandName.toLowerCase().includes(needle) || b.slug.includes(needle)))
    .sort((a, b) => Number(b.brandName.toLowerCase().startsWith(needle)) - Number(a.brandName.toLowerCase().startsWith(needle)) || a.brandName.localeCompare(b.brandName))
    .slice(0, limit)
    .map((b) => ({ slug: b.slug, name: b.brandName, claimed: b.claimed, cityId: b.cityId }));
}

export const placeTypeOptions = () => Object.values(PLACE_TYPES).map((t) => ({ id: t.id, label: t.label }));

// ---------------------------------------------------------------------------
// Host console: Locations
// ---------------------------------------------------------------------------

function assertPlaceOwner(ctx: HostContext) {
  assertCan(ctx, "locations");
  if (ctx.host.status !== "approved") throw forbidden("Your host account isn't approved yet");
}

/** The brand's places (hidden ones included, so the owner sees them) with what the editor needs. */
export async function hostPlaces(ctx: HostContext) {
  assertPlaceOwner(ctx);
  const [places, cities] = await Promise.all([repo.places.listByHost(ctx.host.id, { includeHidden: true }), repo.cities.listAll()]);
  const areaNames = new Map<string, string>();
  for (const cityId of new Set(places.map((p) => p.cityId))) for (const a of await repo.areas.listByCity(cityId)) areaNames.set(a.id, a.name);
  return places.map((p) => {
    const c = cities.find((x) => x.id === p.cityId);
    return {
      place: p,
      photos: p.media.map((m) => `/media/${m}`),
      city: c?.name ?? "",
      area: p.areaId ? areaNames.get(p.areaId) ?? null : null,
      type: PLACE_TYPES[p.type]?.label ?? p.type,
      publicHref: c && c.active && p.status !== "hidden" ? `/${c.slug}/p/${p.slug}` : null,
    };
  });
}
export type HostPlaceRow = Awaited<ReturnType<typeof hostPlaces>>[number];

export async function hostEditPlace(ctx: HostContext, placeId: string, input: HostPlaceEditInput, now = new Date()) {
  assertPlaceOwner(ctx);
  const place = await repo.places.byId(placeId);
  if (!place || place.hostId !== ctx.host.id) throw notFound("Location not found");
  const patch = await toPatch(ctx.user.id, HostPlaceEditSchema.parse(input), place);
  return repo.places.update(placeId, { ...patch, updatedAt: now.toISOString() });
}
