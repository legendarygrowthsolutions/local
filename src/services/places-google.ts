import "server-only";
import type { Place } from "@/contracts";
import { distanceKm, GOOGLE_CHECK_MAX_AGE_DAYS, isGenericName, normaliseBrandName, type PlaceType } from "@/lib/places";
import {
  googlePlacesKey, GooglePlacesError, placeDetails, searchPlaceId, type GoogleClientOptions, type GooglePlace, type GooglePlaceField,
} from "@/lib/google-places";
import { repo } from "@/repositories";
import { notFound } from "./errors";

/**
 * Google Places (New) for imported places: matching our places to Google place ids (the matcher,
 * `scripts/places/match_google.ts`) and the cached rating/reviews shown by `GoogleRating`.
 *
 * What we keep from Google, and for how long:
 *   - on `places`: google_place_id (allowed forever), google_business_status and google_checked_at (the
 *     inputs to `placeIndexable`). Never names, addresses, phones, ratings or reviews.
 *   - in `google_place_cache`: a Details response for at most GOOGLE_CACHE_MAX_AGE_DAYS; older entries
 *     count as missing and are pruned by `pruneGooglePlaceCache`.
 * None of it ever goes into schema.org markup.
 */

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/** A candidate must be this close to our coordinates to match. */
export const MATCH_MAX_M = 300;
/** …and this close when our name is generic ("Hanuman Mandir", "Cafe"), where many places share it. */
export const MATCH_MAX_M_GENERIC = 100;
/** Same name but further than MATCH_MAX_M, up to this: reported as ambiguous (moved? wrong pin?). */
const NEAR_MISS_M = 1000;
/** Candidates checked per place (Text Search page size). Each costs one Details (Pro) call. */
export const DEFAULT_CANDIDATES = 3;

/** Details fields for judging a candidate. All Essentials/Pro → billed as one "Place Details Pro" call. */
export const MATCH_FIELDS = ["id", "displayName", "location", "businessStatus", "primaryType", "types"] as const satisfies readonly GooglePlaceField[];
/** Details fields for re-checking a place whose id we already have ("Place Details Pro"). */
export const RECHECK_FIELDS = ["id", "businessStatus", "primaryType", "types"] as const satisfies readonly GooglePlaceField[];

const words = (s: string) => s.split(" ").filter(Boolean);

/**
 * How well two names agree after `normaliseBrandName` (branch suffixes, company forms and localities
 * dropped): "strong" (same name, one contained in the other, or ≥ 75 % shared words), "weak" (some
 * overlap) or "none". An empty normalised name (e.g. a name in Devanagari) is never more than "none".
 */
export function nameAgreement(ours: string, theirs: string, localities: string[] = []): "strong" | "weak" | "none" {
  const a = normaliseBrandName(ours, localities);
  const b = normaliseBrandName(theirs, localities);
  if (!a || !b) return "none";
  if (a === b || a.replace(/ /g, "") === b.replace(/ /g, "")) return "strong";
  const wa = new Set(words(a));
  const wb = new Set(words(b));
  const shared = [...wa].filter((w) => wb.has(w)).length;
  const union = new Set([...wa, ...wb]).size;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const shortWords = Math.min(wa.size, wb.size);
  // "barbeque nation" inside "barbeque nation sadar": the whole shorter name, and it identifies something.
  if (shared === shortWords && !isGenericName(short) && (shortWords >= 2 || short.length >= 6) && ` ${long} `.includes(` ${short} `)) return "strong";
  if (union && shared / union >= 0.75) return "strong";
  // Some overlap that isn't just category words ("cafe", "mandir").
  const sharedSpecific = [...wa].filter((w) => wb.has(w) && !isGenericName(w)).length;
  if (sharedSpecific > 0 && shared / union >= 0.33) return "weak";
  return "none";
}

export interface CandidateJudgement {
  id: string;
  name: string | null;
  distanceM: number | null;
  names: "strong" | "weak" | "none";
  confident: boolean;
  /** Close enough in name and place that a human should look (not confident). */
  nearMiss: boolean;
  businessStatus: string | null;
  primaryType: string | null;
}

/** Judge one Details response against our place. */
export function judgeCandidate(place: Pick<Place, "name" | "lat" | "lng">, g: GooglePlace, localities: string[] = []): CandidateJudgement {
  const name = g.displayName?.text ?? null;
  const loc = g.location;
  const distanceM = loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude) ? Math.round(distanceKm(place, { lat: loc.latitude!, lng: loc.longitude! }) * 1000) : null;
  const names = name ? nameAgreement(place.name, name, localities) : "none";
  const generic = isGenericName(normaliseBrandName(place.name, localities));
  const maxM = generic ? MATCH_MAX_M_GENERIC : MATCH_MAX_M;
  const confident = names === "strong" && distanceM !== null && distanceM <= maxM;
  const nearMiss = !confident && distanceM !== null && ((names === "strong" && distanceM <= NEAR_MISS_M) || (names === "weak" && distanceM <= MATCH_MAX_M));
  return { id: g.id ?? "", name, distanceM, names, confident, nearMiss, businessStatus: g.businessStatus ?? null, primaryType: g.primaryType ?? null };
}

// ---------- Type cross-check ----------

/** Google (Table A) primary types → our place type. Only the ones that clearly map. */
const GOOGLE_TYPE_MAP: Record<string, PlaceType> = {
  restaurant: "restaurant", food_court: "restaurant", meal_takeaway: "restaurant", meal_delivery: "restaurant", diner: "restaurant", fast_food_restaurant: "restaurant",
  cafe: "cafe", coffee_shop: "cafe", tea_house: "cafe", bakery: "cafe", dessert_shop: "cafe", juice_shop: "cafe", ice_cream_shop: "cafe", cafeteria: "cafe",
  bar: "bar", wine_bar: "bar", cocktail_bar: "bar", lounge_bar: "bar", bar_and_grill: "bar", pub: "pub", irish_pub: "pub", brewery: "brewery", brewpub: "brewery",
  night_club: "nightclub",
  hotel: "hotel", lodging: "hotel", resort_hotel: "hotel", motel: "hotel", inn: "hotel", guest_house: "hotel", hostel: "hotel", bed_and_breakfast: "hotel", extended_stay_hotel: "hotel",
  banquet_hall: "banquet", wedding_venue: "banquet",
  event_venue: "event-space", convention_center: "event-space", auditorium: "event-space",
  park: "park", city_park: "park", garden: "park", botanical_garden: "park", national_park: "park", state_park: "park", dog_park: "park",
  lake: "lake",
  museum: "museum", history_museum: "museum", art_museum: "museum", art_gallery: "gallery",
  performing_arts_theater: "theatre", comedy_club: "theatre", concert_hall: "theatre", opera_house: "theatre", amphitheatre: "theatre",
  movie_theater: "cinema",
  gym: "gym", fitness_center: "gym", yoga_studio: "gym", pilates_studio: "gym",
  stadium: "sports", arena: "sports", sports_complex: "sports", sports_club: "sports", athletic_field: "sports", swimming_pool: "sports", golf_course: "sports",
  sports_activity_location: "sports", sports_coaching: "sports", ice_skating_rink: "sports", bowling_alley: "sports", playground: "sports",
  tourist_attraction: "attraction", zoo: "attraction", aquarium: "attraction", amusement_park: "attraction", water_park: "attraction", historical_landmark: "attraction",
  historical_place: "attraction", monument: "attraction", observation_deck: "attraction", planetarium: "attraction", amusement_center: "attraction", cultural_landmark: "attraction",
  hindu_temple: "temple", place_of_worship: "temple", buddhist_temple: "temple", shinto_shrine: "temple",
  shopping_mall: "mall",
};
/** Our types that blur into each other on Google (a brewery listed as a bar, a lake as a park…): no suggestion within a family. */
const FAMILIES: PlaceType[][] = [
  ["restaurant", "cafe", "bar", "pub", "brewery", "nightclub"],
  ["hotel", "banquet", "event-space"],
  ["event-space", "theatre"],
  ["park", "lake", "attraction"],
  ["museum", "gallery", "attraction"],
  ["temple", "attraction"],
  ["gym", "sports"],
  ["mall", "cinema", "attraction"],
];
const sameFamily = (a: PlaceType, b: PlaceType) => a === b || FAMILIES.some((f) => f.includes(a) && f.includes(b));

/**
 * A type suggestion when Google clearly disagrees with ours, else null. "Clearly": Google's primary
 * type maps to a type outside our type's family, or maps to nothing we have and none of Google's
 * other types fit ours (e.g. our "gym" vs Google's "bicycle_store").
 */
export function typeSuggestion(ours: PlaceType, g: Pick<GooglePlace, "primaryType" | "types">): { google: string; suggested: PlaceType | null } | null {
  const primary = g.primaryType;
  if (!primary) return null;
  const mapped = GOOGLE_TYPE_MAP[primary];
  if (mapped) return sameFamily(ours, mapped) ? null : { google: primary, suggested: mapped };
  const others = (g.types ?? []).map((t) => GOOGLE_TYPE_MAP[t]).filter((t): t is PlaceType => !!t);
  if (others.some((t) => sameFamily(ours, t))) return null;
  // Generic Google buckets say nothing either way.
  if (["point_of_interest", "establishment", "store", "food"].includes(primary)) return null;
  return { google: primary, suggested: others[0] ?? null };
}

// ---------- Running the matcher ----------

export type MatchOutcome = "matched" | "ambiguous" | "not_found" | "closed" | "error";

export interface PlaceMatchResult {
  placeId: string;
  slug: string;
  name: string;
  outcome: MatchOutcome;
  googlePlaceId: string | null;
  businessStatus: string | null;
  /** What we did to `status`. */
  statusChange: { from: string; to: string } | null;
  typeSuggestion: { ours: PlaceType; google: string; suggested: PlaceType | null } | null;
  candidates: CandidateJudgement[];
  calls: { search: number; details: number };
  error?: string;
}

export interface GoogleMatchReport {
  city: string;
  dryRun: boolean;
  /** Set when nothing could run (no API key). */
  skipped: "no_key" | null;
  selected: number;
  estimate: GoogleCallEstimate;
  calls: { search: number; details: number };
  counts: Record<MatchOutcome, number>;
  results: PlaceMatchResult[];
}

export interface GoogleCallEstimate {
  places: number;
  /** Text Search Essentials (IDs Only): no charge. */
  textSearch: number;
  /** Place Details Pro, worst case (every candidate checked). */
  detailsMax: number;
  /** Rough USD for the Details calls at list price, before Google's monthly free usage (5,000 Pro calls). */
  detailsUsdMax: number;
}

/** Place Details Pro, USD per call (list price, 0–100k/month tier). */
export const DETAILS_PRO_USD = 17 / 1000;

/** Worst-case calls for checking these places: one search + `candidates` Details each, or one Details for a place with a known id. */
export function estimateGoogleCalls(places: Pick<Place, "googlePlaceId">[], candidates = DEFAULT_CANDIDATES): GoogleCallEstimate {
  const known = places.filter((p) => p.googlePlaceId).length;
  const fresh = places.length - known;
  // A known id that turns out gone falls back to a search: count it as a full search too.
  const textSearch = fresh + known;
  const detailsMax = known + textSearch * candidates;
  return { places: places.length, textSearch, detailsMax, detailsUsdMax: Math.round(detailsMax * DETAILS_PRO_USD * 100) / 100 };
}

/**
 * Places in a city due for a Google check: not hidden, and never checked or last checked more than
 * GOOGLE_CHECK_MAX_AGE_DAYS ago (matched or not — an unmatched place isn't retried every run). With
 * `recheck`, every non-hidden place. Oldest check first; `limit` caps the list.
 */
export async function placesDueForGoogle(cityId: string, opts: { recheck?: boolean; limit?: number; now?: Date } = {}): Promise<Place[]> {
  const now = opts.now ?? new Date();
  const cutoff = now.getTime() - GOOGLE_CHECK_MAX_AGE_DAYS * 86_400_000;
  const all = await repo.places.listByCity(cityId);
  const due = all.filter((p) => {
    if (opts.recheck) return true;
    const t = p.googleCheckedAt ? Date.parse(p.googleCheckedAt) : NaN;
    return Number.isNaN(t) || t < cutoff;
  });
  due.sort((a, b) => (a.googleCheckedAt ?? "").localeCompare(b.googleCheckedAt ?? "") || a.name.localeCompare(b.name));
  return opts.limit != null ? due.slice(0, Math.max(0, opts.limit)) : due;
}

const STORED_STATUSES = new Set(["OPERATIONAL", "CLOSED_TEMPORARILY", "CLOSED_PERMANENTLY"]);

/** Our status after a confirmed match: OPERATIONAL verifies, CLOSED_PERMANENTLY hides, anything else leaves it. Never un-hides. */
function nextStatus(current: Place["status"], businessStatus: string | null): Place["status"] {
  if (current === "hidden") return current;
  if (businessStatus === "CLOSED_PERMANENTLY") return "hidden";
  if (businessStatus === "OPERATIONAL") return "verified";
  return current;
}

/**
 * Match one place: re-check its known Google id, or search (IDs only) and judge each candidate with a
 * Pro Details call. Exactly one confident candidate = matched; two or more = ambiguous; none but a
 * near miss = ambiguous; else not found. Returns what to write; `runGoogleMatch` writes it.
 */
export async function matchOnePlace(place: Place, ctx: { localities: string[]; candidates?: number; client?: GoogleClientOptions }): Promise<PlaceMatchResult> {
  const out: PlaceMatchResult = {
    placeId: place.id, slug: place.slug, name: place.name, outcome: "not_found", googlePlaceId: null, businessStatus: null, statusChange: null,
    typeSuggestion: null, candidates: [], calls: { search: 0, details: 0 },
  };
  const finish = (g: GooglePlace, id: string) => {
    out.googlePlaceId = id;
    out.businessStatus = g.businessStatus ?? null;
    out.outcome = g.businessStatus === "CLOSED_PERMANENTLY" ? "closed" : "matched";
    const next = nextStatus(place.status, out.businessStatus);
    if (next !== place.status) out.statusChange = { from: place.status, to: next };
    const s = typeSuggestion(place.type, g);
    if (s) out.typeSuggestion = { ours: place.type, ...s };
    return out;
  };

  try {
    if (place.googlePlaceId) {
      out.calls.details++;
      const g = await placeDetails(place.googlePlaceId, RECHECK_FIELDS, ctx.client);
      // Google can retire an id (404) or hand back a newer one for the same place.
      if (g) return finish(g, g.id || place.googlePlaceId);
    }
    out.calls.search++;
    const ids = await searchPlaceId(place.name, place.address, place.lat, place.lng, { ...ctx.client, pageSize: ctx.candidates ?? DEFAULT_CANDIDATES });
    const seen = new Set<string>();
    const details = new Map<string, GooglePlace>();
    for (const { id } of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.calls.details++;
      const g = await placeDetails(id, MATCH_FIELDS, ctx.client);
      if (!g) continue;
      details.set(id, g);
      out.candidates.push({ ...judgeCandidate(place, g, ctx.localities), id });
    }
    const confident = out.candidates.filter((c) => c.confident);
    if (confident.length === 1) return finish(details.get(confident[0].id)!, confident[0].id);
    out.outcome = confident.length > 1 || out.candidates.some((c) => c.nearMiss) ? "ambiguous" : "not_found";
    return out;
  } catch (e) {
    out.outcome = "error";
    out.error = e instanceof GooglePlacesError ? e.message : "Unexpected error";
    return out;
  }
}

/**
 * Check a city's due places against Google (see `placesDueForGoogle`) and write the results:
 *   - matched: google_place_id, google_business_status, google_checked_at; status → verified when
 *     OPERATIONAL (hidden places are never selected, so never un-hidden);
 *   - closed (CLOSED_PERMANENTLY): as matched, and status → hidden (claimed brands' places too);
 *   - ambiguous / not found: only google_checked_at (so the next run doesn't pay again before
 *     GOOGLE_CHECK_MAX_AGE_DAYS; use `recheck` to force). A previously known id that's now gone is cleared.
 *   - error: nothing written; retried next run.
 * `dryRun` makes no API calls and writes nothing: it reports the selection and the estimate.
 * Without GOOGLE_PLACES_API_KEY it does the same and sets `skipped: "no_key"`.
 */
export async function runGoogleMatch(opts: {
  citySlug: string;
  limit?: number;
  dryRun?: boolean;
  recheck?: boolean;
  now?: Date;
  candidates?: number;
  client?: GoogleClientOptions;
  onResult?: (r: PlaceMatchResult, i: number, total: number) => void;
}): Promise<GoogleMatchReport> {
  const now = opts.now ?? new Date();
  const city = await repo.cities.bySlug(opts.citySlug);
  if (!city) throw notFound(`City ${opts.citySlug} not found`);
  const places = await placesDueForGoogle(city.id, { recheck: opts.recheck, limit: opts.limit, now });
  const key = opts.client?.key === undefined ? googlePlacesKey() : opts.client.key;
  const report: GoogleMatchReport = {
    city: city.slug, dryRun: !!opts.dryRun, skipped: key ? null : "no_key", selected: places.length,
    estimate: estimateGoogleCalls(places, opts.candidates), calls: { search: 0, details: 0 },
    counts: { matched: 0, ambiguous: 0, not_found: 0, closed: 0, error: 0 }, results: [],
  };
  if (opts.dryRun || !key) return report;

  const areas = await repo.areas.listByCity(city.id);
  const localities = [...areas.map((a) => a.name), city.name];
  const iso = now.toISOString();
  const client = { ...opts.client, key };

  for (const [i, place] of places.entries()) {
    const r = await matchOnePlace(place, { localities, candidates: opts.candidates, client });
    report.calls.search += r.calls.search;
    report.calls.details += r.calls.details;
    report.counts[r.outcome]++;
    report.results.push(r);
    if (r.outcome === "matched" || r.outcome === "closed") {
      await repo.places.update(place.id, {
        googlePlaceId: r.googlePlaceId,
        googleBusinessStatus: STORED_STATUSES.has(r.businessStatus ?? "") ? (r.businessStatus as Place["googleBusinessStatus"]) : null,
        googleCheckedAt: iso,
        ...(r.statusChange ? { status: r.statusChange.to as Place["status"] } : {}),
        updatedAt: iso,
      });
    } else if (r.outcome !== "error") {
      // Unmatched: remember we looked. A stale id we couldn't confirm any more is dropped with its status.
      await repo.places.update(place.id, { googlePlaceId: null, googleBusinessStatus: null, googleCheckedAt: iso, updatedAt: iso });
    }
    opts.onResult?.(r, i, places.length);
  }
  return report;
}

// ---------------------------------------------------------------------------
// Cached Details for display (GoogleRating)
// ---------------------------------------------------------------------------

/** Google content may be cached at most 30 days. */
export const GOOGLE_CACHE_MAX_AGE_DAYS = 30;
/** Rating, count, reviews and the Maps link: one "Place Details Enterprise + Atmosphere" call (reviews set the tier). */
export const RATING_FIELDS = ["googleMapsUri", "rating", "reviews", "userRatingCount"] as const satisfies readonly GooglePlaceField[];
/** Reviews kept and shown per place. */
export const MAX_REVIEWS = 3;

export interface GoogleRatingReview {
  author: string;
  authorUri: string | null;
  authorPhotoUri: string | null;
  rating: number | null;
  relativeTime: string | null;
  text: string;
  googleMapsUri: string | null;
}
export interface GoogleRatingData {
  rating: number | null;
  userRatingCount: number;
  reviews: GoogleRatingReview[];
  googleMapsUri: string | null;
}

const httpsOrNull = (u: string | undefined) => (u && /^https:\/\//i.test(u) ? u : null);

/** Only what the widget shows (and so only what we cache). */
export function toRatingData(g: GooglePlace | null): GoogleRatingData {
  return {
    rating: typeof g?.rating === "number" ? g.rating : null,
    userRatingCount: typeof g?.userRatingCount === "number" ? g.userRatingCount : 0,
    reviews: (g?.reviews ?? [])
      .filter((r) => r.text?.text?.trim() || r.originalText?.text?.trim())
      .slice(0, MAX_REVIEWS)
      .map((r) => ({
        author: r.authorAttribution?.displayName?.trim() || "A Google user",
        authorUri: httpsOrNull(r.authorAttribution?.uri),
        authorPhotoUri: httpsOrNull(r.authorAttribution?.photoUri),
        rating: typeof r.rating === "number" ? r.rating : null,
        relativeTime: r.relativePublishTimeDescription ?? null,
        text: (r.text?.text ?? r.originalText?.text ?? "").trim(),
        googleMapsUri: httpsOrNull(r.googleMapsUri),
      })),
    googleMapsUri: httpsOrNull(g?.googleMapsUri),
  };
}

/** A cached payload, if it still has the shape the widget renders (else treated as a miss). */
function asRatingData(v: unknown): GoogleRatingData | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Partial<GoogleRatingData>;
  if (!(d.rating === null || typeof d.rating === "number") || typeof d.userRatingCount !== "number" || !Array.isArray(d.reviews)) return null;
  if (!(d.googleMapsUri === null || typeof d.googleMapsUri === "string")) return null;
  const okReview = (r: Partial<GoogleRatingReview>) => r && typeof r.author === "string" && typeof r.text === "string";
  return d.reviews.every(okReview) ? (d as GoogleRatingData) : null;
}

const maskKey = (fields: readonly string[]) => [...fields].sort().join(",");
const isFresh = (fetchedAt: string, now: Date) => {
  const t = Date.parse(fetchedAt);
  return !Number.isNaN(t) && now.getTime() - t < GOOGLE_CACHE_MAX_AGE_DAYS * 86_400_000 && t <= now.getTime() + 60_000;
};

/**
 * Rating, review count, up to MAX_REVIEWS reviews and the Maps link for a Google place: from the
 * cache when fetched within 30 days, else one Details call (2.5 s timeout, no retry: it runs inline in a page render) that refreshes
 * the cache. A place Google doesn't know is cached as "no rating" so it isn't asked again every view.
 * Null without a key, on a malformed id, or when the fetch fails (an expired entry is never served).
 */
export async function getGoogleRating(googlePlaceId: string, opts: { now?: Date; client?: GoogleClientOptions } = {}): Promise<GoogleRatingData | null> {
  const key = opts.client?.key === undefined ? googlePlacesKey() : opts.client.key;
  if (!key || !googlePlaceId) return null;
  const now = opts.now ?? new Date();
  const fields = maskKey(RATING_FIELDS);
  const hit = await repo.googlePlaceCache.get(googlePlaceId);
  if (hit && hit.fields === fields && isFresh(hit.fetchedAt, now)) {
    try {
      const parsed = asRatingData(JSON.parse(hit.payload));
      if (parsed) return parsed;
    } catch {}
  }
  try {
    const g = await placeDetails(googlePlaceId, RATING_FIELDS, { timeoutMs: 2500, retries: 0, ...opts.client, key });
    const data = toRatingData(g);
    await repo.googlePlaceCache.put(googlePlaceId, { fields, payload: JSON.stringify(data), fetchedAt: now.toISOString() });
    return data;
  } catch {
    return null;
  }
}

/** Delete cache entries older than GOOGLE_CACHE_MAX_AGE_DAYS. Returns how many. */
export async function pruneGooglePlaceCache(now = new Date()): Promise<number> {
  return repo.googlePlaceCache.pruneBefore(new Date(now.getTime() - GOOGLE_CACHE_MAX_AGE_DAYS * 86_400_000).toISOString());
}
