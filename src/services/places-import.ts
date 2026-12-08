import "server-only";
import type { Area, City, Host, Place } from "@/contracts";
import { newId } from "@/lib/crypto";
import {
  brandDisplayName, brandSlugFrom, distanceKm, fsqTags, GROUPABLE_TYPES, isGenericName, matchArea, normaliseBrandName, normaliseIndianPhone,
  placeSlugBase, placeTypeForFsq, splitFsqLabels, uniquePlaceSlug, type PlaceType,
} from "@/lib/places";
import { uniqueSlug } from "@/lib/slug";
import { repo } from "@/repositories";
import type { BrandSummary } from "@/repositories/types";
import { notFound } from "./errors";
import { newPlaceId } from "./places";

/**
 * Foursquare OS Places (Apache 2.0) → brands and places, for one city. Used by
 * `scripts/places/import_fsq.ts`; kept here so the test suite can run it against every database.
 *
 * Idempotent on `fsq_place_id`: a re-run updates what Foursquare owns and never duplicates. Slugs,
 * status, brand, Google fields, description, media and venue links are never rewritten. A place that
 * nobody has touched yet (status `unverified`, brand unclaimed) also gets its name, type and area
 * refreshed; one that was verified, hidden or claimed only gets its source metadata refreshed.
 */

export const FSQ_COLUMNS = [
  "fsq_place_id", "name", "latitude", "longitude", "address", "locality", "region", "postcode", "tel", "website", "email", "instagram",
  "facebook_id", "fsq_category_labels", "date_created", "date_refreshed", "date_closed", "unresolved_flags",
] as const;
export type FsqRow = Record<(typeof FSQ_COLUMNS)[number], string>;

/** RFC 4180 CSV (quoted fields, doubled quotes, CRLF or LF) → rows keyed by the header. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

export interface FsqFilter {
  /** Max distance from the city centre. */
  radiusKm: number;
  /** Foursquare must have refreshed the record on or after this date (YYYY-MM-DD). */
  refreshedSince: string;
  /** Accepted postcode prefixes (a missing postcode is fine). */
  postcodePrefixes: string[];
}
/** Same normalised name and phone within this distance (or same name within a third of it) = one place listed twice. */
export const NEAR_DUPLICATE_KM = 0.3;

export const DEFAULT_FSQ_FILTER: FsqFilter = { radiusKm: 25, refreshedSince: "2024-01-01", postcodePrefixes: ["440", "441"] };

/**
 * Public landmarks rarely list a phone number (a lake, a park, a temple): for these types a missing or
 * unusable phone isn't a reason to drop the row. Everything else still needs one.
 */
export const PHONE_OPTIONAL_TYPES: ReadonlySet<PlaceType> = new Set<PlaceType>(["park", "lake", "museum", "gallery", "temple", "attraction"]);

export type RejectReason = "near_duplicate" | "no_id" | "closed" | "flagged" | "no_type" | "stale" | "bad_location" | "too_far" | "bad_postcode" | "no_phone" | "bad_phone";

/** One row that passed the filter, with everything derived from it. */
export interface FsqCandidate {
  fsqId: string;
  name: string;
  type: PlaceType;
  labels: string[];
  lat: number;
  lng: number;
  address: string | null;
  postcode: string | null;
  /** E.164; null only for PHONE_OPTIONAL_TYPES. */
  phone: string | null;
  website: string | null;
  email: string | null;
  instagram: string | null;
  refreshedAt: string;
  createdAt: string | null;
  area: Area | null;
  /** normaliseBrandName(name) */
  key: string;
}

const orNull = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

/** Apply the filter to one row: a candidate, or the first reason it was rejected. */
export function checkFsqRow(r: Record<string, string>, city: City, areas: Area[], filter: FsqFilter = DEFAULT_FSQ_FILTER): FsqCandidate | RejectReason {
  const fsqId = r.fsq_place_id?.trim();
  const name = r.name?.trim();
  if (!fsqId || !name) return "no_id";
  if (r.date_closed?.trim()) return "closed";
  if (r.unresolved_flags?.trim()) return "flagged";
  const labels = splitFsqLabels(r.fsq_category_labels);
  const type = placeTypeForFsq(labels);
  if (!type) return "no_type";
  const refreshed = r.date_refreshed?.trim() ?? "";
  if (!refreshed || refreshed < filter.refreshedSince) return "stale";
  const lat = Number(r.latitude);
  const lng = Number(r.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return "bad_location";
  if (distanceKm(city, { lat, lng }) > filter.radiusKm) return "too_far";
  const postcode = orNull(r.postcode)?.replace(/\s+/g, "") ?? null;
  if (postcode && (!/^\d{6}$/.test(postcode) || !filter.postcodePrefixes.some((p) => postcode.startsWith(p)))) return "bad_postcode";
  const phoneOptional = PHONE_OPTIONAL_TYPES.has(type);
  if (!r.tel?.trim() && !phoneOptional) return "no_phone";
  const phone = normaliseIndianPhone(r.tel);
  if (!phone && !phoneOptional) return "bad_phone";
  const address = orNull(r.address);
  const area = matchArea(areas, { text: [address, r.locality].filter(Boolean).join(" "), lat, lng });
  const website = orNull(r.website);
  return {
    fsqId, name, type, labels, lat, lng, address, postcode, phone,
    website: website && !/^https?:\/\//i.test(website) ? `https://${website}` : website,
    email: orNull(r.email)?.toLowerCase() ?? null,
    instagram: orNull(r.instagram)?.replace(/^@/, "") ?? null,
    refreshedAt: refreshed,
    createdAt: orNull(r.date_created),
    area,
    key: normaliseBrandName(name, [...areas.map((a) => a.name), city.name]),
  };
}

export interface ImportReport {
  city: string;
  dryRun: boolean;
  rows: number;
  accepted: number;
  rejects: Partial<Record<RejectReason | "duplicate_row", number>>;
  byType: Partial<Record<PlaceType, number>>;
  places: { created: number; updated: number; unchanged: number };
  brands: { created: number; reused: number };
  /** Brands with more than one place in this import. */
  multiLocation: { brand: string; slug: string; places: number; existing: boolean }[];
  /** Imported places attached to an existing claimed host (by name, same city): check these by hand. */
  claimedMatches: { brand: string; slug: string; places: string[] }[];
  /** Places imported earlier whose Foursquare row is now rejected (left as they are). */
  nowRejected: { fsqId: string; slug: string; reason: string }[];
}

interface BrandRef {
  id: string;
  slug: string;
  name: string;
  claimed: boolean;
  isNew: boolean;
}

/**
 * Import (or, with `dryRun`, only plan) one city's Foursquare CSV. Every new place is `unverified`;
 * every new brand is an unclaimed host (`claimed: false`, status `pending`, no members).
 *
 * Grouping: places whose names normalise to the same non-generic name, of a type that can be a chain
 * (GROUPABLE_TYPES), become one brand. Everything else gets a brand of its own. Before creating a
 * brand, an existing one with the same normalised name is reused: an approved claimed host in the same city, or
 * an unclaimed brand in the same city (or any city when this import has several of that name).
 */
export async function importFsqPlaces(opts: { csv: string; citySlug: string; dryRun?: boolean; now?: Date; filter?: Partial<FsqFilter> }): Promise<ImportReport> {
  const now = opts.now ?? new Date();
  const iso = now.toISOString();
  const filter = { ...DEFAULT_FSQ_FILTER, ...opts.filter };
  const city = await repo.cities.bySlug(opts.citySlug);
  if (!city) throw notFound(`City ${opts.citySlug} not found`);
  const areas = await repo.areas.listByCity(city.id);
  const rows = parseCsv(opts.csv);

  const report: ImportReport = {
    city: city.slug, dryRun: !!opts.dryRun, rows: rows.length, accepted: 0, rejects: {}, byType: {},
    places: { created: 0, updated: 0, unchanged: 0 }, brands: { created: 0, reused: 0 }, multiLocation: [], claimedMatches: [], nowRejected: [],
  };

  // 1. Filter.
  const accepted: FsqCandidate[] = [];
  const rejectedIds = new Map<string, RejectReason>();
  const seen = new Set<string>();
  for (const r of rows) {
    const c = checkFsqRow(r, city, areas, filter);
    if (typeof c === "string") {
      report.rejects[c] = (report.rejects[c] ?? 0) + 1;
      if (r.fsq_place_id) rejectedIds.set(r.fsq_place_id.trim(), c);
      continue;
    }
    if (seen.has(c.fsqId)) {
      report.rejects.duplicate_row = (report.rejects.duplicate_row ?? 0) + 1;
      continue;
    }
    seen.add(c.fsqId);
    // Foursquare often has the same outlet twice (same name, a few metres apart, usually the same phone): keep the first.
    const dupe = (a: FsqCandidate) => {
      if (a.key !== c.key) return false;
      const km = distanceKm(a, c);
      return km < NEAR_DUPLICATE_KM && ((a.phone !== null && a.phone === c.phone) || km < NEAR_DUPLICATE_KM / 3);
    };
    if (accepted.some(dupe)) {
      report.rejects.near_duplicate = (report.rejects.near_duplicate ?? 0) + 1;
      rejectedIds.set(c.fsqId, "near_duplicate");
      continue;
    }
    accepted.push(c);
    report.byType[c.type] = (report.byType[c.type] ?? 0) + 1;
  }
  report.accepted = accepted.length;

  const existing = await repo.places.byFsqIds([...accepted.map((c) => c.fsqId), ...rejectedIds.keys()]);
  for (const [fsqId, reason] of rejectedIds) {
    const p = existing.get(fsqId);
    if (p && p.cityId === city.id) report.nowRejected.push({ fsqId, slug: p.slug, reason });
  }

  // 2. Group into brands.
  const groups = new Map<string, FsqCandidate[]>();
  for (const c of accepted) {
    const groupable = GROUPABLE_TYPES.has(c.type) && !isGenericName(c.key);
    const k = groupable ? `n:${c.key}` : `p:${c.fsqId}`;
    const g = groups.get(k);
    if (g) g.push(c);
    else groups.set(k, [c]);
  }

  // Brand index: every host, claimed or not, by normalised name.
  const allBrands = await repo.hosts.brandSummaries();
  const localities = [...areas.map((a) => a.name), city.name];
  const byKey = new Map<string, BrandSummary[]>();
  for (const b of allBrands) {
    const k = normaliseBrandName(b.brandName, localities);
    if (!k || isGenericName(k)) continue;
    byKey.set(k, [...(byKey.get(k) ?? []), b]);
  }
  const brandById = new Map(allBrands.map((b) => [b.id, b]));
  const hostSlugs = new Set(allBrands.map((b) => b.slug));
  const placeSlugs = await repo.places.slugsInCity(city.id);

  const newHosts: Host[] = [];
  const inserts: Place[] = [];
  const updates: { id: string; patch: Partial<Place> }[] = [];
  const claimedMatches = new Map<string, { brand: string; slug: string; places: string[] }>();

  for (const [k, group] of groups) {
    // An earlier import already placed some of these: keep that brand.
    const prior = group.map((c) => existing.get(c.fsqId)).find((p) => p);
    let brand: BrandRef | null = null;
    if (prior) {
      const b = brandById.get(prior.hostId);
      brand = b ? { id: b.id, slug: b.slug, name: b.brandName, claimed: b.claimed, isNew: false } : { id: prior.hostId, slug: "", name: "", claimed: false, isNew: false };
    } else if (!isGenericName(group[0].key)) {
      const matches = byKey.get(group[0].key) ?? [];
      // A place that can't be part of a chain (a temple, a park) only ever joins a real host of the same name.
      const chain = k.startsWith("n:");
      const pick =
        matches.find((b) => b.claimed && b.status === "approved" && b.cityId === city.id) ??
        (chain ? matches.find((b) => !b.claimed && b.cityId === city.id) : undefined) ??
        (chain && group.length > 1 ? matches.find((b) => !b.claimed) : undefined);
      if (pick) brand = { id: pick.id, slug: pick.slug, name: pick.brandName, claimed: pick.claimed, isNew: false };
    }
    if (!brand) {
      const name = mostCommon(group.map((c) => brandDisplayName(c.name))).slice(0, 120);
      const slug = await uniqueSlug(brandSlugFrom(name), (s) => hostSlugs.has(s));
      hostSlugs.add(slug);
      const first = group[0];
      const host: Host = {
        id: newId("h"), userId: null, type: "venue", slug, brandName: name, cityId: city.id, bio: "", instagram: first.instagram, kycStatus: "none",
        status: "pending", since: (first.createdAt ?? iso).slice(0, 7) + "-01", contactName: "", contactPhone: "", email: null, website: first.website,
        gstin: null, expectedPerMonth: "", wantsPaid: false, documents: [], reviewNote: null, submittedAt: iso, settings: null, mode: "marketplace", claimed: false,
      };
      newHosts.push(host);
      const summary: BrandSummary = { id: host.id, slug, brandName: name, cityId: city.id, status: "pending", claimed: false };
      brandById.set(host.id, summary);
      if (!isGenericName(group[0].key)) byKey.set(group[0].key, [...(byKey.get(group[0].key) ?? []), summary]);
      brand = { id: host.id, slug, name, claimed: false, isNew: true };
      report.brands.created++;
    } else report.brands.reused++;

    if (group.length > 1) report.multiLocation.push({ brand: brand.name, slug: brand.slug, places: group.length, existing: !brand.isNew });

    for (const c of group) {
      const { cuisines, tags } = fsqTags(c.labels);
      const prev = existing.get(c.fsqId);
      if (prev) {
        const patch: Partial<Place> = { fsqCategories: c.labels, fsqRefreshedAt: c.refreshedAt };
        const untouched = prev.status === "unverified" && !brand.claimed;
        if (untouched) {
          Object.assign(patch, {
            name: c.name, type: c.type, areaId: c.area?.id ?? null, address: c.address, postcode: c.postcode, lat: c.lat, lng: c.lng,
            phone: c.phone, website: c.website, email: c.email, instagram: c.instagram, cuisines, tags,
          } satisfies Partial<Place>);
        }
        const changed = Object.entries(patch).filter(([key, v]) => JSON.stringify(v) !== JSON.stringify(prev[key as keyof Place]));
        if (changed.length) {
          updates.push({ id: prev.id, patch: { ...Object.fromEntries(changed), updatedAt: iso } });
          report.places.updated++;
        } else report.places.unchanged++;
        continue;
      }
      const slug = await uniquePlaceSlug(placeSlugBase(c.name, c.area?.name, city.name), (s) => placeSlugs.has(s));
      placeSlugs.add(slug);
      inserts.push({
        id: newPlaceId(), hostId: brand.id, cityId: city.id, areaId: c.area?.id ?? null, slug, name: c.name, type: c.type, address: c.address,
        postcode: c.postcode, lat: c.lat, lng: c.lng, phone: c.phone, website: c.website, email: c.email, instagram: c.instagram, openingHours: null,
        priceRange: null, cuisines, tags, media: [], description: null, venueId: null, status: "unverified", source: "fsq", fsqPlaceId: c.fsqId,
        fsqCategories: c.labels, fsqRefreshedAt: c.refreshedAt, googlePlaceId: null, googleBusinessStatus: null, googleCheckedAt: null,
        createdAt: iso, updatedAt: iso,
      });
      report.places.created++;
      if (brand.claimed) {
        const m = claimedMatches.get(brand.id) ?? { brand: brand.name, slug: brand.slug, places: [] };
        m.places.push(slug);
        claimedMatches.set(brand.id, m);
      }
    }
  }
  report.claimedMatches = [...claimedMatches.values()];
  report.multiLocation.sort((a, b) => b.places - a.places || a.brand.localeCompare(b.brand));

  // 3. Write.
  if (!opts.dryRun) {
    await repo.transaction(async () => {
      for (const h of newHosts) await repo.hosts.insert(h);
      for (const p of inserts) await repo.places.insert(p);
      for (const u of updates) await repo.places.update(u.id, u.patch);
    });
  }
  return report;
}

function mostCommon(xs: string[]): string {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}
