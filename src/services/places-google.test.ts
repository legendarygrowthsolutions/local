import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { City, Host, Place } from "@/contracts";
import { GOOGLE_PLACES_BASE, searchPlaceId, type GooglePlace } from "@/lib/google-places";
import { repo } from "@/repositories";
import { setupTestDb } from "@/test/db";
import { GoogleRating } from "@/components/places/google-rating";
import {
  estimateGoogleCalls, getGoogleRating, GOOGLE_CACHE_MAX_AGE_DAYS, judgeCandidate, nameAgreement, pruneGooglePlaceCache, RATING_FIELDS, runGoogleMatch,
  typeSuggestion,
} from "./places-google";

const now = setupTestDb();
const DAY = 86_400_000;
const KEY = "test-key-not-real";

/** A fake Places API: `search` maps a query substring → candidate ids; `places` maps id → Details. Records every call. */
function fakeGoogle(opts: { search?: Record<string, string[]>; places?: Record<string, GooglePlace>; fail?: number[] } = {}) {
  const calls: { url: string; mask: string; key: string; body?: { textQuery: string; locationBias: { circle: { radius: number } } } }[] = [];
  const fail = [...(opts.fail ?? [])];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = init?.headers as Record<string, string>;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, mask: headers["X-Goog-FieldMask"], key: headers["X-Goog-Api-Key"], body });
    const status = fail.shift();
    if (status) return new Response(JSON.stringify({ error: { status: "UNAVAILABLE" } }), { status });
    if (url.endsWith("/places:searchText")) {
      const hit = Object.entries(opts.search ?? {}).find(([q]) => body.textQuery.includes(q));
      return Response.json({ places: (hit?.[1] ?? []).map((id) => ({ id })) });
    }
    const id = url.slice(`${GOOGLE_PLACES_BASE}/places/`.length).split("?")[0];
    const p = opts.places?.[id];
    if (!p) return new Response(JSON.stringify({ error: { status: "NOT_FOUND" } }), { status: 404 });
    return Response.json(p);
  }) as typeof fetch;
  return { calls, client: { fetch: fetchImpl, sleep: async () => {}, key: KEY } };
}

let city: City;
let host: Host;
let n = 0;
async function addPlace(patch: Partial<Place>): Promise<Place> {
  n++;
  const iso = now.toISOString();
  return repo.places.insert({
    id: `pl_gtest_${n}`, hostId: host.id, cityId: city.id, areaId: null, slug: `gtest-${n}`, name: `Place ${n}`, type: "cafe", address: "Dharampeth",
    postcode: null, lat: 21.14, lng: 79.06, phone: null, website: null, email: null, instagram: null, openingHours: null, priceRange: null, cuisines: [], tags: [],
    media: [], description: null, venueId: null, status: "unverified", source: "fsq", fsqPlaceId: `gtest_${n}`, fsqCategories: [], fsqRefreshedAt: null,
    googlePlaceId: null, googleBusinessStatus: null, googleCheckedAt: null, createdAt: iso, updatedAt: iso, ...patch,
  });
}
/** A Google place `dm` metres north of (21.14, 79.06). */
const g = (id: string, name: string, dm: number, extra: Partial<GooglePlace> = {}): GooglePlace => ({
  id, displayName: { text: name }, location: { latitude: 21.14 + dm / 111_320, longitude: 79.06 }, businessStatus: "OPERATIONAL", primaryType: "cafe", types: ["cafe"], ...extra,
});

beforeAll(async () => {
  city = (await repo.cities.bySlug("nagpur"))!;
  const iso = now.toISOString();
  host = await repo.hosts.insert({
    id: "h_gtest", userId: null, type: "venue", slug: "gtest-brand", brandName: "Gtest", cityId: city.id, bio: "", instagram: null, kycStatus: "none", status: "pending",
    since: "2020-01-01", contactName: "", contactPhone: "", email: null, website: null, gstin: null, expectedPerMonth: "", wantsPaid: false, documents: [],
    reviewNote: null, submittedAt: iso, settings: null, mode: "marketplace", claimed: false,
  });
});

describe("name and type checks", () => {
  it("agrees on names after normalisation", () => {
    expect(nameAgreement("Cafe Coffee Day - Dharampeth", "Café Coffee Day", ["Dharampeth"])).toBe("strong");
    expect(nameAgreement("Barbeque Nation", "Barbeque Nation Sadar")).toBe("strong");
    expect(nameAgreement("Testbrew Taproom Pvt Ltd", "Testbrew Taproom")).toBe("strong");
    expect(nameAgreement("Barbeque Nation", "Barbeque Grill")).toBe("weak");
    expect(nameAgreement("Cafe Coffee Day", "Cafe Mocha")).toBe("none");
    expect(nameAgreement("हनुमान मंदिर", "Hanuman Mandir")).toBe("none");
  });

  it("generic names need a much closer candidate", () => {
    const temple = { name: "Hanuman Mandir", lat: 21.14, lng: 79.06 };
    expect(judgeCandidate(temple, g("x", "Hanuman Mandir", 60)).confident).toBe(true);
    expect(judgeCandidate(temple, g("x", "Hanuman Mandir", 200)).confident).toBe(false);
    expect(judgeCandidate({ ...temple, name: "Poddareshwar Ram Mandir" }, g("x", "Poddareshwar Ram Mandir", 200)).confident).toBe(true);
  });

  it("suggests a type only on a clear disagreement", () => {
    expect(typeSuggestion("gym", { primaryType: "bicycle_store", types: ["bicycle_store", "store"] })).toEqual({ google: "bicycle_store", suggested: null });
    expect(typeSuggestion("gym", { primaryType: "fitness_center" })).toBeNull();
    expect(typeSuggestion("brewery", { primaryType: "bar" })).toBeNull(); // same family
    expect(typeSuggestion("cafe", { primaryType: "hindu_temple" })).toEqual({ google: "hindu_temple", suggested: "temple" });
    expect(typeSuggestion("park", { primaryType: "point_of_interest" })).toBeNull();
  });

  it("estimates calls: one free search + N Pro Details per place, one Details for a known id", () => {
    const e = estimateGoogleCalls([{ googlePlaceId: null }, { googlePlaceId: null }, { googlePlaceId: "abc" }], 3);
    expect(e).toMatchObject({ places: 3, textSearch: 3, detailsMax: 10 });
  });
});

describe("Google Places client", () => {
  it("no key → no request", async () => {
    const f = fakeGoogle();
    expect(await searchPlaceId("x", null, 21, 79, { ...f.client, key: null })).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it("searches with an IDs-only mask and a ≤ 2 km bias, key in the header only", async () => {
    const f = fakeGoogle({ search: { Foo: ["a", "b"] } });
    expect(await searchPlaceId("Foo", "Bar Road", 21, 79, { ...f.client, radiusM: 50_000 })).toEqual([{ id: "a" }, { id: "b" }]);
    expect(f.calls[0].mask).toBe("places.id");
    expect(f.calls[0].body!.locationBias.circle.radius).toBe(2000);
    expect(f.calls[0].url).not.toContain(KEY);
    expect(f.calls[0].key).toBe(KEY);
  });

  it("retries 429/5xx with backoff, then succeeds", async () => {
    const f = fakeGoogle({ search: { Foo: ["a"] }, fail: [429, 503] });
    expect(await searchPlaceId("Foo", null, 21, 79, f.client)).toEqual([{ id: "a" }]);
    expect(f.calls).toHaveLength(3);
  });

  it("gives up after the retries without leaking the key", async () => {
    const f = fakeGoogle({ fail: [500, 500, 500, 500] });
    const err = await searchPlaceId("Foo", null, 21, 79, f.client).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/HTTP 500/);
    expect((err as Error).message).not.toContain(KEY);
  });
});

describe("matcher", () => {
  it("no key → reports, calls nothing, writes nothing", async () => {
    const p = await addPlace({ name: "No Key Cafe" });
    const f = fakeGoogle();
    const r = await runGoogleMatch({ citySlug: "nagpur", now, client: { ...f.client, key: null } });
    expect(r.skipped).toBe("no_key");
    expect(r.results).toEqual([]);
    expect(f.calls).toHaveLength(0);
    expect((await repo.places.byId(p.id))!.googleCheckedAt).toBeNull();
  });

  it("dry run → no calls, no writes, an estimate", async () => {
    const f = fakeGoogle();
    const r = await runGoogleMatch({ citySlug: "nagpur", now, dryRun: true, client: f.client });
    expect(r.selected).toBeGreaterThan(0);
    expect(r.estimate.textSearch).toBe(r.selected);
    expect(f.calls).toHaveLength(0);
  });

  it("matches confidently, verifies OPERATIONAL, hides CLOSED_PERMANENTLY, leaves ambiguous / far / unknown unmatched", async () => {
    // Earlier tests' places (and any seeded ones) are checked too; mark them done so this run sees only ours.
    for (const p of await repo.places.listByCity(city.id)) await repo.places.update(p.id, { googleCheckedAt: now.toISOString() });
    const match = await addPlace({ name: "Brewhaus Dharampeth", type: "gym" });
    const closed = await addPlace({ name: "Shutterbug Bistro" });
    const amb = await addPlace({ name: "Twin Peaks Cafe" });
    const far = await addPlace({ name: "Faraway Coffee" });
    const none = await addPlace({ name: "Ghost Kitchen" });
    const temp = await addPlace({ name: "Napping Cafe", status: "verified" });
    const f = fakeGoogle({
      search: {
        Brewhaus: ["G_brew", "G_other"],
        Shutterbug: ["G_shut"],
        "Twin Peaks": ["G_tp1", "G_tp2"],
        Faraway: ["G_far"],
        Ghost: ["G_unrelated"],
        Napping: ["G_nap"],
      },
      places: {
        G_brew: g("G_brew", "Brewhaus", 40, { primaryType: "bicycle_store", types: ["bicycle_store", "store"] }),
        G_other: g("G_other", "Sunrise Bakery", 20),
        G_shut: g("G_shut", "Shutterbug Bistro", 10, { businessStatus: "CLOSED_PERMANENTLY" }),
        G_tp1: g("G_tp1", "Twin Peaks Cafe", 50),
        G_tp2: g("G_tp2", "Twin Peaks Cafe", 120),
        G_far: g("G_far", "Faraway Coffee", 650),
        G_unrelated: g("G_unrelated", "Laxmi Hardware", 30),
        G_nap: g("G_nap", "Napping Cafe", 30, { businessStatus: "CLOSED_TEMPORARILY" }),
      },
    });
    const r = await runGoogleMatch({ citySlug: "nagpur", now, client: f.client });
    const res = (id: string) => r.results.find((x) => x.placeId === id)!;
    expect(r.selected).toBe(6);
    expect(r.counts).toEqual({ matched: 2, closed: 1, ambiguous: 2, not_found: 1, error: 0 });
    // Masks: free IDs-only search, Pro details.
    expect(f.calls.filter((c) => c.url.endsWith(":searchText")).every((c) => c.mask === "places.id")).toBe(true);
    expect(f.calls.filter((c) => !c.url.endsWith(":searchText")).every((c) => c.mask === "id,displayName,location,businessStatus,primaryType,types")).toBe(true);
    expect(r.calls).toEqual({ search: 6, details: 8 });

    expect(await repo.places.byId(match.id)).toMatchObject({ googlePlaceId: "G_brew", googleBusinessStatus: "OPERATIONAL", googleCheckedAt: now.toISOString(), status: "verified", type: "gym" });
    expect(res(match.id).typeSuggestion).toEqual({ ours: "gym", google: "bicycle_store", suggested: null });

    expect(await repo.places.byId(closed.id)).toMatchObject({ googlePlaceId: "G_shut", googleBusinessStatus: "CLOSED_PERMANENTLY", status: "hidden" });
    expect(res(closed.id).outcome).toBe("closed");

    expect(res(amb.id).outcome).toBe("ambiguous");
    expect(await repo.places.byId(amb.id)).toMatchObject({ googlePlaceId: null, status: "unverified", googleCheckedAt: now.toISOString() });
    expect(res(far.id).outcome).toBe("ambiguous"); // same name, 650 m away: a human should look
    expect(await repo.places.byId(far.id)).toMatchObject({ googlePlaceId: null, status: "unverified" });
    expect(res(none.id).outcome).toBe("not_found");
    expect(await repo.places.byId(none.id)).toMatchObject({ googlePlaceId: null, googleBusinessStatus: null });

    // Temporarily closed: matched, status kept (verified isn't downgraded; indexability drops on its own).
    expect(await repo.places.byId(temp.id)).toMatchObject({ googlePlaceId: "G_nap", googleBusinessStatus: "CLOSED_TEMPORARILY", status: "verified" });

    // Nothing is due again until the check is 90 days old (hidden places are never checked).
    const again = await runGoogleMatch({ citySlug: "nagpur", now, client: f.client, dryRun: true });
    expect(again.selected).toBe(0);
    const later = await runGoogleMatch({ citySlug: "nagpur", now: new Date(now.getTime() + 91 * DAY), client: f.client, dryRun: true });
    expect(later.estimate.places).toBeGreaterThanOrEqual(5);
  });

  it("re-checks a known id with one Details call; an id Google dropped falls back to a search", async () => {
    for (const p of await repo.places.listByCity(city.id)) await repo.places.update(p.id, { googleCheckedAt: now.toISOString() });
    const known = await addPlace({ name: "Known Cafe", googlePlaceId: "G_known" });
    const gone = await addPlace({ name: "Moved Cafe", googlePlaceId: "G_gone" });
    const f = fakeGoogle({ search: { Moved: ["G_new"] }, places: { G_known: { id: "G_known", businessStatus: "OPERATIONAL", primaryType: "cafe" }, G_new: g("G_new", "Moved Cafe", 15) } });
    const r = await runGoogleMatch({ citySlug: "nagpur", now, client: f.client });
    expect(r.calls).toEqual({ search: 1, details: 3 });
    expect(f.calls[0].mask).toBe("id,businessStatus,primaryType,types");
    expect(await repo.places.byId(known.id)).toMatchObject({ googlePlaceId: "G_known", status: "verified" });
    expect(await repo.places.byId(gone.id)).toMatchObject({ googlePlaceId: "G_new", status: "verified" });
  });

  it("a claimed brand's permanently closed place is hidden too", async () => {
    for (const p of await repo.places.listByCity(city.id)) await repo.places.update(p.id, { googleCheckedAt: now.toISOString() });
    const iso = now.toISOString();
    const claimed = await repo.hosts.insert({ ...host, id: "h_gtest_claimed", slug: "gtest-claimed", brandName: "Gtest Claimed", claimed: true, status: "approved", submittedAt: iso });
    const p = await addPlace({ name: "Claimed Closed Cafe", hostId: claimed.id });
    const f = fakeGoogle({ search: { "Claimed Closed": ["G_cc"] }, places: { G_cc: g("G_cc", "Claimed Closed Cafe", 5, { businessStatus: "CLOSED_PERMANENTLY" }) } });
    const r = await runGoogleMatch({ citySlug: "nagpur", now, client: f.client });
    expect(r.results[0]).toMatchObject({ outcome: "closed", statusChange: { from: "unverified", to: "hidden" } });
    expect(await repo.places.byId(p.id)).toMatchObject({ status: "hidden", googleBusinessStatus: "CLOSED_PERMANENTLY" });
  });

  it("API errors write nothing and are counted", async () => {
    for (const p of await repo.places.listByCity(city.id)) await repo.places.update(p.id, { googleCheckedAt: now.toISOString() });
    const p = await addPlace({ name: "Flaky Cafe" });
    const f = fakeGoogle({ fail: [403] });
    const r = await runGoogleMatch({ citySlug: "nagpur", now, client: f.client });
    expect(r.counts.error).toBe(1);
    expect(f.calls).toHaveLength(1); // 403 isn't retried
    expect((await repo.places.byId(p.id))!.googleCheckedAt).toBeNull();
  });
});

describe("rating cache", () => {
  const details: GooglePlace = {
    rating: 4.4, userRatingCount: 1234, googleMapsUri: "https://maps.google.com/?cid=1",
    reviews: [1, 2, 3, 4, 5].map((i) => ({
      rating: 5, relativePublishTimeDescription: "a month ago", text: { text: `Review ${i}` }, googleMapsUri: `https://maps.google.com/r${i}`,
      authorAttribution: { displayName: `Author ${i}`, uri: `https://www.google.com/maps/contrib/${i}`, photoUri: `https://lh3.googleusercontent.com/a${i}` },
    })),
  };

  it("fetches once, serves from the cache within 30 days, refetches after", async () => {
    const f = fakeGoogle({ places: { G_rated: { id: "G_rated", ...details } } });
    const a = await getGoogleRating("G_rated", { now, client: f.client });
    expect(a).toMatchObject({ rating: 4.4, userRatingCount: 1234, googleMapsUri: "https://maps.google.com/?cid=1" });
    expect(a!.reviews).toHaveLength(3);
    expect(a!.reviews[0]).toMatchObject({ author: "Author 1", authorUri: "https://www.google.com/maps/contrib/1", text: "Review 1", googleMapsUri: "https://maps.google.com/r1" });
    expect(f.calls[0].mask).toBe(RATING_FIELDS.join(","));

    await getGoogleRating("G_rated", { now: new Date(now.getTime() + 29 * DAY), client: f.client });
    expect(f.calls).toHaveLength(1);
    await getGoogleRating("G_rated", { now: new Date(now.getTime() + (GOOGLE_CACHE_MAX_AGE_DAYS + 1) * DAY), client: f.client });
    expect(f.calls).toHaveLength(2);
  });

  it("never serves an expired entry when the refetch fails", async () => {
    const ok = fakeGoogle({ places: { G_exp: { id: "G_exp", ...details } } });
    expect(await getGoogleRating("G_exp", { now, client: ok.client })).not.toBeNull();
    const down = fakeGoogle({ fail: [500, 500] });
    expect(await getGoogleRating("G_exp", { now: new Date(now.getTime() + 31 * DAY), client: down.client })).toBeNull();
  });

  it("a malformed cache row is a miss, not a crash", async () => {
    await repo.googlePlaceCache.put("G_bad", { fields: [...RATING_FIELDS].sort().join(","), payload: "{}", fetchedAt: now.toISOString() });
    const f = fakeGoogle({ places: { G_bad: { id: "G_bad", rating: 3.9, userRatingCount: 7 } } });
    expect(await getGoogleRating("G_bad", { now, client: f.client })).toMatchObject({ rating: 3.9, userRatingCount: 7 });
    expect(f.calls).toHaveLength(1);
  });

  it("caches 'unknown to Google' too, and prunes old entries", async () => {
    const f = fakeGoogle();
    expect(await getGoogleRating("G_missing", { now, client: f.client })).toEqual({ rating: null, userRatingCount: 0, reviews: [], googleMapsUri: null });
    await getGoogleRating("G_missing", { now, client: f.client });
    expect(f.calls).toHaveLength(1);
    const pruned = await pruneGooglePlaceCache(new Date(now.getTime() + 31 * DAY));
    expect(pruned).toBeGreaterThanOrEqual(1);
    expect(await repo.googlePlaceCache.get("G_missing")).toBeNull();
  });

  it("no key → null, nothing fetched", async () => {
    const f = fakeGoogle();
    expect(await getGoogleRating("G_rated", { now, client: { ...f.client, key: null } })).toBeNull();
    expect(f.calls).toHaveLength(0);
  });
});

describe("GoogleRating widget", () => {
  it("renders the rating, reviews with author attribution, and Google Maps attribution from a fresh cache entry", async () => {
    const prev = process.env.GOOGLE_PLACES_API_KEY;
    process.env.GOOGLE_PLACES_API_KEY = KEY;
    // Any real request would be a bug here: the entry below is fresh.
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network in tests"));
    try {
      const data = {
        rating: 4.3, userRatingCount: 812, googleMapsUri: "https://maps.google.com/?cid=42",
        reviews: [{ author: "Asha K", authorUri: "https://www.google.com/maps/contrib/1", authorPhotoUri: "https://lh3.googleusercontent.com/a1", rating: 4, relativeTime: "2 weeks ago", text: "Great filter coffee.", googleMapsUri: "https://maps.google.com/r1" }],
      };
      await repo.googlePlaceCache.put("G_widget", { fields: [...RATING_FIELDS].sort().join(","), payload: JSON.stringify(data), fetchedAt: new Date().toISOString() });
      const el = await GoogleRating({ placeId: "G_widget", placeName: "Widget Cafe" });
      expect(el).not.toBeNull();
      const html = renderToStaticMarkup(el!);
      expect(html).toContain("Google Maps");
      expect(html).toContain('translate="no"');
      expect(html).toContain("4.3");
      expect(html).toContain("812 ratings");
      expect(html).toContain("Asha K");
      expect(html).toContain("https://www.google.com/maps/contrib/1");
      expect(html).toContain("https://lh3.googleusercontent.com/a1");
      expect(html).toContain("https://maps.google.com/r1");
      expect(html).toContain("https://maps.google.com/?cid=42");
      expect(html).toContain("See on Google Maps");
      expect(html).not.toContain("application/ld+json");
      expect(spy).not.toHaveBeenCalled();

      // Expired entry + failing fetch → nothing, no throw.
      await repo.googlePlaceCache.put("G_widget", { fields: [...RATING_FIELDS].sort().join(","), payload: JSON.stringify(data), fetchedAt: new Date(Date.now() - 31 * DAY).toISOString() });
      expect(await GoogleRating({ placeId: "G_widget", placeName: "Widget Cafe" })).toBeNull();
    } finally {
      spy.mockRestore();
      if (prev === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
      else process.env.GOOGLE_PLACES_API_KEY = prev;
    }
  });

  it("renders nothing without a key or a place id", async () => {
    const prev = process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_API_KEY;
    try {
      expect(await GoogleRating({ placeId: "G_rated", placeName: "X" })).toBeNull();
      process.env.GOOGLE_PLACES_API_KEY = KEY;
      expect(await GoogleRating({ placeId: null, placeName: "X" })).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
      else process.env.GOOGLE_PLACES_API_KEY = prev;
    }
  });
});
