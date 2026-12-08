import "server-only";

/**
 * Minimal Google Places API (New) client: Text Search and Place Details over REST
 * (https://places.googleapis.com/v1). Server-only.
 *
 * The key is GOOGLE_PLACES_API_KEY. It's sent in the `X-Goog-Api-Key` header only — never in a URL,
 * a log line or an error message — and never reaches the client. Without a key every call is a no-op
 * (`searchPlaceId` → [], `placeDetails` → null) and makes no request.
 *
 * Billing is decided by the field mask (Google's SKUs as of 2026):
 *   - Text Search with `places.id` only → "Text Search Essentials (IDs Only)", no charge.
 *   - Details `id` only → "Place Details Essentials (IDs Only)"; `location`/`types` → Essentials;
 *     `displayName`/`businessStatus`/`primaryType`/`googleMapsUri` → Pro; `rating`/`userRatingCount`/
 *     `nationalPhoneNumber` → Enterprise; `reviews` → "Enterprise + Atmosphere". The highest field wins.
 *
 * Google terms: a place id may be stored forever; any other content at most 30 days, shown with Google
 * Maps attribution, never in our schema.org markup.
 */

export const GOOGLE_PLACES_BASE = "https://places.googleapis.com/v1";

/** The API key, or null when it isn't configured. */
export function googlePlacesKey(): string | null {
  const k = process.env.GOOGLE_PLACES_API_KEY?.trim();
  return k ? k : null;
}

export type GoogleBusinessStatusRaw = "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | "FUTURE_OPENING" | "BUSINESS_STATUS_UNSPECIFIED";

export interface GoogleAuthorAttribution {
  displayName?: string;
  uri?: string;
  photoUri?: string;
}
export interface GoogleReview {
  name?: string;
  relativePublishTimeDescription?: string;
  rating?: number;
  text?: { text?: string; languageCode?: string };
  originalText?: { text?: string; languageCode?: string };
  authorAttribution?: GoogleAuthorAttribution;
  publishTime?: string;
  googleMapsUri?: string;
}
/** The subset of a Places (New) `Place` this app asks for. Every field is optional: only masked fields come back. */
export interface GooglePlace {
  id?: string;
  displayName?: { text?: string; languageCode?: string };
  location?: { latitude?: number; longitude?: number };
  formattedAddress?: string;
  businessStatus?: GoogleBusinessStatusRaw;
  primaryType?: string;
  types?: string[];
  nationalPhoneNumber?: string;
  rating?: number;
  userRatingCount?: number;
  reviews?: GoogleReview[];
  googleMapsUri?: string;
}
export type GooglePlaceField = keyof GooglePlace;

export interface GoogleClientOptions {
  /** Injected for tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Injected for tests (so backoff doesn't wait). */
  sleep?: (ms: number) => Promise<void>;
  /** Per attempt. Default 8 s. */
  timeoutMs?: number;
  /** Extra attempts after the first on 429 / 5xx / network errors. Default 3. */
  retries?: number;
  /** Overrides GOOGLE_PLACES_API_KEY (tests). */
  key?: string | null;
}

/** A failed call. Never carries the key or the request headers. */
export class GooglePlacesError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "GooglePlacesError";
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const retryable = (status: number) => status === 429 || status >= 500;

/** One request with timeout and exponential backoff (0.5 s, 1 s, 2 s… plus jitter). 404 → null. */
async function call<T>(url: string, init: { method: "GET" | "POST"; fieldMask: string; body?: unknown }, opts: GoogleClientOptions, key: string): Promise<T | null> {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const retries = opts.retries ?? 3;
  const timeoutMs = opts.timeoutMs ?? 8000;
  let last: GooglePlacesError | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250));
    let res: Response;
    try {
      res = await doFetch(url, {
        method: init.method,
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": init.fieldMask },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      last = new GooglePlacesError(timedOut ? `Google Places timed out after ${timeoutMs} ms` : "Google Places request failed (network)", null);
      continue;
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404) return null;
    // Google's error body names the problem (e.g. "API key not valid") without echoing the key.
    let detail = "";
    try {
      const j = (await res.json()) as { error?: { status?: string; message?: string } };
      detail = [j.error?.status, j.error?.message].filter(Boolean).join(": ").slice(0, 200);
    } catch {}
    last = new GooglePlacesError(`Google Places HTTP ${res.status}${detail ? ` (${detail})` : ""}`, res.status);
    if (!retryable(res.status)) break;
  }
  throw last ?? new GooglePlacesError("Google Places request failed", null);
}

export interface SearchOptions extends GoogleClientOptions {
  /** Candidates to return, 1–20. Default 3. */
  pageSize?: number;
  /** Location-bias circle radius in metres, at most 2000. Default 2000. */
  radiusM?: number;
}

/**
 * Candidate Google place ids for a place we know by name, address and coordinates: Text Search with an
 * IDs-only field mask (no charge) biased to a ≤ 2 km circle around the point. Google's order (relevance).
 */
export async function searchPlaceId(name: string, address: string | null, lat: number, lng: number, opts: SearchOptions = {}): Promise<{ id: string }[]> {
  const key = opts.key === undefined ? googlePlacesKey() : opts.key;
  if (!key) return [];
  const textQuery = [name, address].filter((s) => s && s.trim()).join(", ");
  const body = {
    textQuery,
    pageSize: Math.min(Math.max(opts.pageSize ?? 3, 1), 20),
    languageCode: "en",
    regionCode: "IN",
    locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: Math.min(opts.radiusM ?? 2000, 2000) } },
  };
  const r = await call<{ places?: { id?: string }[] }>(`${GOOGLE_PLACES_BASE}/places:searchText`, { method: "POST", fieldMask: "places.id", body }, opts, key);
  return (r?.places ?? []).filter((p): p is { id: string } => typeof p.id === "string" && p.id.length > 0).map((p) => ({ id: p.id }));
}

/**
 * Place Details for one id with exactly `fields` as the mask (pick the cheapest set you need). Null when
 * there's no key or Google doesn't know the id (404). Throws GooglePlacesError on other failures.
 */
export async function placeDetails(placeId: string, fields: readonly GooglePlaceField[], opts: GoogleClientOptions = {}): Promise<GooglePlace | null> {
  const key = opts.key === undefined ? googlePlacesKey() : opts.key;
  if (!key) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(placeId)) throw new GooglePlacesError("Malformed Google place id", null);
  if (!fields.length) throw new GooglePlacesError("Empty field mask", null);
  return call<GooglePlace>(`${GOOGLE_PLACES_BASE}/places/${placeId}?languageCode=en&regionCode=IN`, { method: "GET", fieldMask: fields.join(",") }, opts, key);
}
