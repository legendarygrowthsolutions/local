import "server-only";
import type { Area, City, Host, OpeningHours, Place, Resource, SlotRule, User, Venue } from "@/contracts";
import { reference } from "@/db/seed/reference";
import { newId } from "@/lib/crypto";
import { normaliseIndianPhone, placeSlugBase, uniquePlaceSlug } from "@/lib/places";
import { hostSlugFrom, uniqueSlug } from "@/lib/slug";
import { repo } from "@/repositories";
import type { ImportRun } from "@/repositories/types";
import { badRequest, conflict, ServiceError } from "../../errors";
import { getImportRun, runSnapshot, type RunSummary } from "../runs";
import {
  isDropped, isSkippedEvent, kmIds, transformEvent, transformVenues, type CityContext, type KmDropped, type KmEventOut, type KmSnapshot, type KmVenueOut,
} from "./transform";

/**
 * Review and apply a finished KheloMore run against the database.
 *
 * Rows are keyed exactly like scripts/crawl/import-venues.ts (h_ngp_*, v_ngp_km<id>, r_ngp_km<id>,
 * sr_r_ngp_km<id> for Nagpur; the city's slug instead of `ngp` elsewhere), so data seeded from the CLI
 * matches. The diff compares exactly what apply writes, so applying twice leaves nothing to apply.
 *
 * What apply writes:
 *  - new venue: its host (if missing; a unique handle is picked), the venue (unique slug in the city,
 *    status live, not featured), its courts and slot rules, and a linked `places` row (type sports).
 *  - changed venue of an import-owned host (no members, no userId): the venue's source fields (name,
 *    summary, description, photos, address, coordinates, amenities, hours label, sports, things to
 *    know, template; status back to live if it was paused as draft), the KheloMore courts and their
 *    slot rules (other courts are kept), the host's name and KheloMore link, and the linked place
 *    (created if missing; refreshed while still `unverified`). Slug, area, featuring and reviews stay.
 *  - changed venue of a claimed host (has members or a userId): nothing, unless the admin ticks
 *    "update courts & prices" for that row; then only the KheloMore courts and slot rules (and a
 *    missing place link is created). Venue text, photos, status and the host are never touched.
 *  - missing at source: optionally paused (venue → draft, place → hidden). Never deleted.
 */

export const SOURCE = "khelomore";

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

export type ChangeKey = "name" | "address" | "coords" | "photos" | "hours" | "prices" | "courts" | "rules" | "details" | "status" | "place" | "brand";
export interface Change {
  key: ChangeKey;
  label: string;
}

export interface VenueRow {
  sourceId: number;
  venueId: string;
  name: string;
  area: string | null;
  hostId: string;
  hostName: string;
  kind: "new" | "changed" | "unchanged";
  /** What apply would write (for a protected host: only what an explicit tick would write). */
  changes: Change[];
  /** Differences that won't be applied because the host is claimed. */
  ignored: Change[];
  /** The host has members or an account: only courts/prices, and only when ticked. */
  protected: boolean;
  courts: number;
  /** "₹600–₹900/hr" */
  price: string;
  notes: string[];
  /** Requests that failed for this venue: its slot grid may be incomplete. */
  fetchErrors: string[];
  status: Venue["status"] | null;
  defaultSelected: boolean;
}
export interface MissingRow {
  venueId: string;
  sourceId: number | null;
  name: string;
  status: Venue["status"];
  hostName: string;
  protected: boolean;
  reason: string;
  /** Already draft with its place hidden (or no place). */
  paused: boolean;
}
export interface DroppedRow extends KmDropped {
  inDb: boolean;
}
export interface EventRow {
  sourceId: number;
  name: string;
  state: "new" | "imported" | "skipped";
  reason: string | null;
  startsAt: string | null;
  venueName: string | null;
  listingId: string | null;
}
export interface Review {
  run: ImportRun;
  city: City;
  crawledAt: string;
  sampleDates: KmSnapshot["sampleDates"];
  counts: { new: number; changed: number; unchanged: number; missing: number; dropped: number; failures: number };
  new: VenueRow[];
  changed: VenueRow[];
  unchanged: VenueRow[];
  missing: MissingRow[];
  dropped: DroppedRow[];
  events: EventRow[];
  /** Failures not tied to one venue (event scan, a venue whose details didn't load). */
  failures: string[];
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

interface Existing {
  venue: Venue;
  resources: Resource[];
  rules: SlotRule[];
}
interface Plan {
  run: ImportRun;
  city: City;
  ctx: CityContext;
  snap: KmSnapshot;
  outs: KmVenueOut[];
  dropped: KmDropped[];
  events: (KmEventOut | { sourceId: number; name: string; reason: string })[];
  existing: Map<string, Existing>;
  /** Our KheloMore venues in this city (by venue id). */
  ours: Venue[];
  places: Map<string, Place>;
  hosts: Map<string, Host>;
  protectedHosts: Set<string>;
  areas: Area[];
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const courtShape = (r: Resource) => [r.name, r.sport, r.indoor, r.surface, r.slotLengthMins, r.capacity];
const hoursShape = (r: SlotRule) => [r.openMins, r.closeMins];
const priceShape = (r: SlotRule) => [r.priceBase, r.pricePeak, r.peak.map((p) => [p.days, p.fromMins, p.toMins])];
const rulesShape = (r: SlotRule) => [r.minMins, r.maxMins, r.bufferMins, r.advanceDays];

/** Weekly hours for the linked place from the venue's listed open/close (null when unknown). */
export function openingHoursOf(hours: { open: string | null; close: string | null }): OpeningHours | null {
  const hm = (t: string | null) => (t && /^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : null);
  const open = hm(hours.open);
  let close = hm(hours.close);
  if (!open || !close) return null;
  if (close >= "23:59") close = "00:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(open) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(close)) return null;
  return [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, opens: open, closes: close }));
}

/** The place fields the importer owns, for a venue as it will be after apply. */
function placeFields(out: KmVenueOut, venue: Pick<Venue, "name" | "address" | "lat" | "lng" | "areaId" | "sports">) {
  return {
    name: venue.name,
    type: "sports" as const,
    address: venue.address,
    lat: venue.lat,
    lng: venue.lng,
    areaId: venue.areaId || null,
    phone: normaliseIndianPhone(out.phone),
    tags: venue.sports,
    openingHours: openingHoursOf(out.hours),
  };
}

const VENUE_FIELDS = ["name", "summary", "description", "media", "address", "lat", "lng", "amenities", "hoursLabel", "sports", "thingsToKnow", "templateId"] as const;
type VenueField = (typeof VENUE_FIELDS)[number];

/** The venue patch apply writes for an import-owned venue. */
function venuePatch(prev: Venue, want: Venue): Partial<Venue> {
  const patch: Partial<Venue> = {};
  for (const k of VENUE_FIELDS) {
    const a = k === "lat" || k === "lng" ? round6(prev[k]) : prev[k];
    const b = k === "lat" || k === "lng" ? round6(want[k]) : want[k];
    if (!same(a, b)) (patch as Record<VenueField, unknown>)[k] = want[k];
  }
  if (prev.status === "draft") patch.status = "live";
  return patch;
}

/** Court-level differences between the KheloMore courts we have and the fetched ones. */
function courtChanges(ids: ReturnType<typeof kmIds>, have: Existing, out: KmVenueOut): Change[] {
  const changes: Change[] = [];
  const mine = have.resources.filter((r) => r.id.startsWith(ids.resourcePrefix));
  const want = new Map(out.resources.map((r) => [r.id, r]));
  const added = out.resources.filter((r) => !mine.some((m) => m.id === r.id));
  const removed = mine.filter((m) => !want.has(m.id));
  const edited = mine.filter((m) => want.has(m.id) && !same(courtShape(m), courtShape(want.get(m.id)!)));
  const parts = [
    added.length ? `added ${added.map((r) => r.name).join(", ")}` : "",
    removed.length ? `removed ${removed.map((r) => r.name).join(", ")}` : "",
    edited.length ? `edited ${edited.map((r) => r.name).join(", ")}` : "",
  ].filter(Boolean);
  if (parts.length) changes.push({ key: "courts", label: `Courts: ${parts.join("; ")}` });
  const ruleOf = (list: SlotRule[], rid: string) => list.find((r) => r.resourceId === rid);
  const diffBy = (shape: (r: SlotRule) => unknown) =>
    out.rules.filter((w) => {
      const h = ruleOf(have.rules, w.resourceId);
      return h && !same(shape(h), shape(w));
    });
  const name = (rid: string) => out.resources.find((r) => r.id === rid)?.name ?? rid;
  const fmtMins = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const hours = diffBy(hoursShape);
  if (hours.length)
    changes.push({
      key: "hours",
      label: `Hours: ${hours.map((w) => { const h = ruleOf(have.rules, w.resourceId)!; return `${name(w.resourceId)} ${fmtMins(h.openMins)}–${fmtMins(h.closeMins)} → ${fmtMins(w.openMins)}–${fmtMins(w.closeMins)}`; }).join("; ")}`,
    });
  const prices = diffBy(priceShape);
  if (prices.length)
    changes.push({
      key: "prices",
      label: `Prices: ${prices.map((w) => { const h = ruleOf(have.rules, w.resourceId)!; return `${name(w.resourceId)} ₹${h.priceBase}/₹${h.pricePeak} → ₹${w.priceBase}/₹${w.pricePeak}${same(h.peak, w.peak) ? "" : " (peak hours)"}`; }).join("; ")}`,
    });
  // A court we have without a rule (shouldn't happen) counts as a rules change.
  const rules = [...diffBy(rulesShape), ...out.rules.filter((w) => mine.some((m) => m.id === w.resourceId) && !ruleOf(have.rules, w.resourceId))];
  if (rules.length) changes.push({ key: "rules", label: `Booking rules (min/max length, advance days): ${rules.map((w) => name(w.resourceId)).join(", ")}` });
  return changes;
}

async function cityContext(city: City): Promise<{ ctx: CityContext; areas: Area[] }> {
  const areas = await repo.areas.listByCity(city.id);
  return { ctx: { id: city.id, slug: city.slug, name: city.name, lat: city.lat, lng: city.lng, areas }, areas };
}

async function plan(runId: string, now: Date): Promise<Plan> {
  const run = await getImportRun(runId, now);
  const snap = await runSnapshot(run);
  const city = (await repo.cities.byId(run.cityId))!;
  const { ctx, areas } = await cityContext(city);
  const ids = kmIds(city);
  const { venues: outs, dropped } = transformVenues(snap, ctx);
  const events = snap.events.map((e) => transformEvent(e, ctx, now));

  const ours = (await repo.venues.listAll()).filter((v) => v.cityId === city.id && v.id.startsWith(ids.venuePrefix));
  const resources = await repo.venues.resources(ours.map((v) => v.id));
  const rules = await repo.venues.slotRules(resources.map((r) => r.id));
  const existing = new Map<string, Existing>();
  for (const v of ours) {
    const rs = resources.filter((r) => r.venueId === v.id);
    existing.set(v.id, { venue: v, resources: rs, rules: rules.filter((r) => rs.some((x) => x.id === r.resourceId)) });
  }
  const places = await repo.places.byVenueIds([...new Set([...ours.map((v) => v.id), ...outs.map((o) => o.venue.id)])]);
  const hostIds = new Set([...ours.map((v) => v.hostId), ...outs.map((o) => o.host.id), ...events.filter((e): e is KmEventOut => !isSkippedEvent(e)).map((e) => e.host.id)]);
  const hosts = new Map<string, Host>();
  const protectedHosts = new Set<string>();
  for (const id of hostIds) {
    const h = await repo.hosts.byId(id);
    if (!h) continue;
    hosts.set(id, h);
    if (h.userId || (await repo.members.listByHost(id)).length) protectedHosts.add(id);
  }
  return { run, city, ctx, snap, outs, dropped, events, existing, ours, places, hosts, protectedHosts, areas };
}

const priceLabel = (rules: SlotRule[]) => {
  if (!rules.length) return "";
  const lo = Math.min(...rules.map((r) => r.priceBase));
  const hi = Math.max(...rules.map((r) => r.pricePeak));
  return lo === hi ? `₹${lo}/hr` : `₹${lo}–₹${hi}/hr`;
};

/** One fetched venue against the database. */
function classify(p: Plan, out: KmVenueOut): VenueRow {
  const ids = kmIds(p.city);
  const have = p.existing.get(out.venue.id);
  const failures = (p.snap.failures ?? []).filter((f) => f.venueId === out.sourceId).map((f) => f.error);
  const base = {
    sourceId: out.sourceId,
    venueId: out.venue.id,
    name: out.venue.name,
    courts: out.resources.length,
    price: priceLabel(out.rules),
    notes: out.notes,
    fetchErrors: failures,
  };
  if (!have) {
    const host = p.hosts.get(out.host.id);
    const prot = p.protectedHosts.has(out.host.id);
    return {
      ...base,
      area: p.areas.find((a) => a.id === out.venue.areaId)?.name ?? null,
      hostId: out.host.id,
      hostName: host?.brandName ?? out.host.brandName,
      kind: "new",
      changes: [{ key: "courts", label: `New venue with ${out.resources.length} ${out.resources.length === 1 ? "court" : "courts"}` }],
      ignored: [],
      protected: prot,
      status: null,
      // A new venue under someone's claimed account, or with a partial slot grid, waits for an explicit tick.
      defaultSelected: !prot && !failures.length,
    };
  }
  const v = have.venue;
  const host = p.hosts.get(v.hostId);
  const prot = p.protectedHosts.has(v.hostId);
  const venueLevel: Change[] = [];
  const patch = venuePatch(v, out.venue);
  if ("name" in patch) venueLevel.push({ key: "name", label: `Name: ${v.name} → ${out.venue.name}` });
  if ("address" in patch) venueLevel.push({ key: "address", label: `Address: ${out.venue.address}` });
  if ("lat" in patch || "lng" in patch) venueLevel.push({ key: "coords", label: `Map pin: ${round6(v.lat)}, ${round6(v.lng)} → ${round6(out.venue.lat)}, ${round6(out.venue.lng)}` });
  if ("media" in patch) venueLevel.push({ key: "photos", label: `Photos: ${v.media.length} → ${out.venue.media.length}` });
  if ("hoursLabel" in patch) venueLevel.push({ key: "hours", label: `Listed hours: ${v.hoursLabel} → ${out.venue.hoursLabel}` });
  const details = (["summary", "description", "amenities", "sports", "thingsToKnow", "templateId"] as const).filter((k) => k in patch);
  if (details.length) venueLevel.push({ key: "details", label: `Details: ${details.join(", ")}` });
  if (patch.status) venueLevel.push({ key: "status", label: "Status: draft (paused) → live" });
  const courts = courtChanges(ids, have, out);
  const place = p.places.get(v.id);
  const placeChanges: Change[] = [];
  if (!place) placeChanges.push({ key: "place", label: "No linked place yet: one will be created (Sports venues list)" });
  else if (!prot && patch.status === "live" && place.status === "hidden") placeChanges.push({ key: "place", label: "Place: hidden while paused → shown again" });
  else if (!prot && place.status === "unverified") {
    const want = placeFields(out, { ...v, ...patch, areaId: v.areaId });
    const diff = (Object.keys(want) as (keyof typeof want)[]).filter((k) => !same(place[k], want[k]));
    if (diff.length) placeChanges.push({ key: "place", label: `Place: ${diff.join(", ")}` });
  }
  const brand: Change[] = [];
  if (!prot && host && v.hostId === out.host.id && (host.brandName !== out.host.brandName || host.website !== out.host.website)) {
    brand.push({ key: "brand", label: `Host: ${[host.brandName !== out.host.brandName ? `name → ${out.host.brandName}` : "", host.website !== out.host.website ? "KheloMore link" : ""].filter(Boolean).join(", ")}` });
  }
  const applicable = prot ? [...courts, ...placeChanges] : [...venueLevel, ...courts, ...placeChanges, ...brand];
  const ignored = prot ? venueLevel : [];
  // Hours shown once: the venue's listed hours and the courts' rule hours both count as "hours".
  return {
    ...base,
    area: p.areas.find((a) => a.id === v.areaId)?.name ?? null,
    hostId: v.hostId,
    hostName: host?.brandName ?? v.hostId,
    kind: applicable.length ? "changed" : "unchanged",
    changes: applicable,
    ignored,
    protected: prot,
    status: v.status,
    defaultSelected: applicable.length > 0 && !prot && !failures.length,
  };
}

/** The review page's data for a finished run. */
export async function reviewImportRun(runId: string, now = new Date()): Promise<Review> {
  const p = await plan(runId, now);
  const ids = kmIds(p.city);
  const rows = p.outs.map((o) => classify(p, o));
  const fetched = new Set(p.outs.map((o) => o.venue.id));
  const droppedIds = new Map(p.dropped.map((d) => [ids.venue(d.sourceId), d]));
  // A venue whose details failed to load isn't "missing": we just don't know.
  const failedVenue = new Set((p.snap.failures ?? []).filter((f) => f.step === "venue" && f.venueId != null).map((f) => ids.venue(f.venueId!)));
  const missing: MissingRow[] = p.ours
    .filter((v) => !fetched.has(v.id) && !failedVenue.has(v.id))
    .map((v) => {
      const d = droppedIds.get(v.id);
      const place = p.places.get(v.id);
      return {
        venueId: v.id,
        sourceId: ids.sourceIdOf(v.id),
        name: v.name,
        status: v.status,
        hostName: p.hosts.get(v.hostId)?.brandName ?? v.hostId,
        protected: p.protectedHosts.has(v.hostId),
        reason: d ? `At KheloMore but dropped by our rules: ${d.reasons.join("; ")}` : "Not listed on KheloMore for this city any more",
        paused: v.status === "draft" && (!place || place.status === "hidden"),
      };
    });
  const listingIds = p.events.filter((e): e is KmEventOut => !isSkippedEvent(e)).map((e) => e.listing.id);
  const existingListings = new Set((await Promise.all(listingIds.map((id) => repo.listings.byId(id)))).filter(Boolean).map((l) => l!.id));
  const events: EventRow[] = p.events.map((e) =>
    isSkippedEvent(e)
      ? { sourceId: e.sourceId, name: e.name, state: "skipped", reason: e.reason, startsAt: null, venueName: null, listingId: null }
      : {
          sourceId: e.sourceId,
          name: e.name,
          state: existingListings.has(e.listing.id) ? "imported" : "new",
          reason: null,
          startsAt: e.sessions[0]?.startsAt ?? null,
          venueName: e.listing.venueName,
          listingId: e.listing.id,
        },
  );
  const failures = (p.snap.failures ?? []).filter((f) => f.step !== "slots").map((f) => (f.venueId ? `Venue ${f.venueId}: ${f.error}` : f.error));
  const by = (k: VenueRow["kind"]) => rows.filter((r) => r.kind === k).sort((a, b) => a.name.localeCompare(b.name));
  const out = {
    run: p.run,
    city: p.city,
    crawledAt: p.snap.crawledAt,
    sampleDates: p.snap.sampleDates,
    new: by("new"),
    changed: by("changed"),
    unchanged: by("unchanged"),
    missing: missing.sort((a, b) => Number(a.paused) - Number(b.paused) || a.name.localeCompare(b.name)),
    dropped: p.dropped.map((d) => ({ ...d, inDb: p.existing.has(ids.venue(d.sourceId)) })),
    events,
    failures,
  };
  return {
    ...out,
    counts: { new: out.new.length, changed: out.changed.length, unchanged: out.unchanged.length, missing: out.missing.length, dropped: out.dropped.length, failures: (p.snap.failures ?? []).length },
  };
}

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------

export interface ApplySelection {
  /** KheloMore venue ids to create or update (new + changed rows). */
  venues: number[];
  /** Of those, rows whose host is claimed: update their courts & prices anyway. */
  allowProtected?: number[];
  /** Our venue ids (missing at source) to pause. */
  pause?: string[];
  /** KheloMore event ids to import as listings. */
  events?: number[];
}

export interface ApplyResult {
  at: string;
  by: string;
  created: { venueId: string; name: string }[];
  updated: { venueId: string; name: string; changes: string[] }[];
  paused: { venueId: string; name: string; from: string }[];
  events: { listingId: string; name: string }[];
  skipped: { id: string; reason: string }[];
}

/** Insert the sport subcategories a venue needs that the database doesn't have yet (from the reference set). */
async function ensureSportCategories(sports: string[]) {
  const have = new Set((await repo.categories.list()).map((c) => c.id));
  for (const s of sports) {
    const id = `cat_sports_${s}`;
    if (have.has(id)) continue;
    const c = reference.categories.find((x) => x.id === id);
    if (c && have.has(c.parentId ?? "")) {
      await repo.categories.insert(c);
      have.add(id);
    }
  }
}

/** A host as the importer would create it, with a free handle. */
async function insertHost(h: Omit<Host, "slug">): Promise<Host> {
  const slug = await uniqueSlug(hostSlugFrom(h.brandName), async (s) => !!(await repo.hosts.bySlug(s)));
  return repo.hosts.insert({ ...h, slug });
}

/** Replace the KheloMore courts of a venue (and their rules), keeping any court the host added. */
async function syncCourts(venueId: string, out: KmVenueOut, prefix: string) {
  const res = await repo.venues.resources([venueId]);
  const rules = await repo.venues.slotRules(res.map((r) => r.id));
  const keep = res.filter((r) => !r.id.startsWith(prefix));
  const keepRules = rules.filter((r) => keep.some((k) => k.id === r.resourceId));
  await repo.venues.replaceResources(venueId, [...keep, ...out.resources], [...keepRules, ...out.rules]);
}

/**
 * Create the venue's place, or refresh the one it has while it's still `unverified` (and `refresh`).
 * `unhide`: the venue is coming back from a pause, so a place hidden by that pause is shown again.
 */
async function upsertPlace(p: Plan, out: KmVenueOut, venue: Venue, refresh: boolean, iso: string, unhide = false): Promise<"created" | "updated" | null> {
  const prev = (await repo.places.byVenueIds([venue.id])).get(venue.id);
  const fields = placeFields(out, venue);
  if (!prev) {
    const taken = await repo.places.slugsInCity(p.city.id);
    const area = p.areas.find((a) => a.id === venue.areaId);
    const slug = await uniquePlaceSlug(placeSlugBase(venue.name, area?.name, p.city.name), (s) => taken.has(s));
    await repo.places.insert({
      id: newId("pl"), hostId: venue.hostId, cityId: p.city.id, slug, postcode: null, website: null, email: null, instagram: null, priceRange: null,
      cuisines: [], media: [], description: null, venueId: venue.id, status: "unverified", source: "khelomore", fsqPlaceId: null, fsqCategories: [],
      fsqRefreshedAt: null, googlePlaceId: null, googleBusinessStatus: null, googleCheckedAt: null, createdAt: iso, updatedAt: iso, ...fields,
    });
    return "created";
  }
  if (refresh && unhide && prev.status === "hidden") {
    await repo.places.update(prev.id, { ...fields, status: "unverified", updatedAt: iso });
    return "updated";
  }
  if (!refresh || prev.status !== "unverified") return null;
  const diff = Object.fromEntries((Object.keys(fields) as (keyof typeof fields)[]).filter((k) => !same(prev[k], fields[k])).map((k) => [k, fields[k]]));
  if (!Object.keys(diff).length) return null;
  await repo.places.update(prev.id, { ...diff, updatedAt: iso });
  return "updated";
}

/**
 * Apply the admin's selection. Each venue is written in its own transaction; a row that no longer
 * qualifies (applied already, host claimed since, fetch error) is skipped with a reason. The result is
 * appended to the run's summary.
 */
export async function applyImportRun(runId: string, admin: User, sel: ApplySelection, now = new Date()): Promise<ApplyResult> {
  if (admin.role !== "admin") throw new ServiceError(403, "forbidden", "Superadmins only");
  const p = await plan(runId, now);
  const ids = kmIds(p.city);
  const iso = now.toISOString();
  const result: ApplyResult = { at: iso, by: admin.id, created: [], updated: [], paused: [], events: [], skipped: [] };
  const allow = new Set(sel.allowProtected ?? []);
  const outs = new Map(p.outs.map((o) => [o.sourceId, o]));
  if (!sel.venues.length && !sel.pause?.length && !sel.events?.length) throw badRequest("Pick at least one row");

  for (const sourceId of new Set(sel.venues)) {
    const out = outs.get(sourceId);
    if (!out) {
      result.skipped.push({ id: String(sourceId), reason: "not in this fetch (or dropped by the rules)" });
      continue;
    }
    const row = classify(p, out);
    if (row.kind === "unchanged") {
      result.skipped.push({ id: row.venueId, reason: "nothing to apply" });
      continue;
    }
    if (row.protected && !allow.has(sourceId)) {
      result.skipped.push({ id: row.venueId, reason: `${row.hostName} is claimed: tick "update courts & prices" to change its courts` });
      continue;
    }
    if (!out.venue.areaId) {
      result.skipped.push({ id: row.venueId, reason: `${p.city.name} has no areas to file it under` });
      continue;
    }
    await repo.transaction(async () => {
      await ensureSportCategories(out.venue.sports);
      if (row.kind === "new") {
        const host = (await repo.hosts.byId(out.host.id)) ?? (await insertHost(out.host));
        const slug = await uniqueSlug(out.venue.slug, async (s) => !!(await repo.venues.bySlug(p.city.id, s)));
        const venue: Venue = { ...out.venue, hostId: host.id, slug };
        await repo.venues.insert(venue);
        await repo.venues.replaceResources(venue.id, out.resources, out.rules);
        await upsertPlace(p, out, venue, !row.protected, iso);
        result.created.push({ venueId: venue.id, name: venue.name });
        return;
      }
      const have = p.existing.get(out.venue.id)!;
      const keys = new Set(row.changes.map((c) => c.key));
      let venue = have.venue;
      const patch = venuePatch(have.venue, out.venue);
      if (!row.protected) {
        if (Object.keys(patch).length) venue = (await repo.venues.update(venue.id, patch)) ?? venue;
        const host = p.hosts.get(venue.hostId);
        if (keys.has("brand") && host) await repo.hosts.update(host.id, { brandName: out.host.brandName, website: out.host.website });
      }
      if (keys.has("courts") || keys.has("hours") || keys.has("prices") || keys.has("rules")) await syncCourts(venue.id, out, ids.resourcePrefix);
      await upsertPlace(p, out, venue, !row.protected, iso, !row.protected && patch.status === "live");
      result.updated.push({ venueId: venue.id, name: venue.name, changes: row.changes.map((c) => c.label) });
    });
  }

  for (const venueId of new Set(sel.pause ?? [])) {
    const v = p.ours.find((x) => x.id === venueId);
    if (!v || p.outs.some((o) => o.venue.id === venueId)) {
      result.skipped.push({ id: venueId, reason: "not missing at source" });
      continue;
    }
    const place = p.places.get(venueId);
    if (v.status === "draft" && (!place || place.status === "hidden")) {
      result.skipped.push({ id: venueId, reason: "already paused" });
      continue;
    }
    await repo.transaction(async () => {
      if (v.status !== "draft") await repo.venues.update(venueId, { status: "draft" });
      if (place && place.status !== "hidden") await repo.places.update(place.id, { status: "hidden", updatedAt: iso });
    });
    result.paused.push({ venueId, name: v.name, from: v.status });
  }

  for (const eventId of new Set(sel.events ?? [])) {
    const e = p.events.find((x) => x.sourceId === eventId);
    if (!e || isSkippedEvent(e)) {
      result.skipped.push({ id: `event ${eventId}`, reason: e && isSkippedEvent(e) ? e.reason : "not in this fetch" });
      continue;
    }
    if (await repo.listings.byId(e.listing.id)) {
      result.skipped.push({ id: e.listing.id, reason: "already imported" });
      continue;
    }
    if (!e.listing.areaId) {
      result.skipped.push({ id: e.listing.id, reason: `${p.city.name} has no areas to file it under` });
      continue;
    }
    await repo.transaction(async () => {
      const host = (await repo.hosts.byId(e.host.id)) ?? (await insertHost(e.host));
      const slug = await uniqueSlug(e.listing.slug, async (s) => !!(await repo.listings.bySlug(p.city.id, s)));
      await repo.listings.insert({ ...e.listing, hostId: host.id, slug });
      await repo.listings.replaceSessions(e.listing.id, e.sessions);
      await repo.listings.replaceTicketTypes(e.listing.id, e.tickets);
    });
    result.events.push({ listingId: e.listing.id, name: e.listing.title });
  }

  // Record it on the run (re-read: another apply may have landed meanwhile).
  await repo.transaction(async () => {
    const run = await repo.importRuns.byId(runId);
    const summary = (run?.summary ?? {}) as RunSummary;
    await repo.importRuns.update(runId, { summary: { ...summary, applies: [...(summary.applies ?? []), result] } });
  });
  return result;
}

/** Guard used by the API: the run must belong to this source. */
export function assertKhelomore(run: ImportRun) {
  if (run.source !== SOURCE) throw conflict("Not a KheloMore run");
}

export { isDropped };
