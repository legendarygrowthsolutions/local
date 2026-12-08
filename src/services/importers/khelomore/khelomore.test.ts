import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { City, User } from "@/contracts";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "../../errors";
import { approveClaim, claimPage, submitClaimDocuments } from "../../claims";
import { placeBySlug, placesByCity } from "../../places";
import { encodeSnapshot, executeImportRun, getImportRun, listImportRuns, runSnapshot, startImportRun, STALE_RUN_MS } from "../runs";
import { crawlCity, kmClient } from "./client";
import { applyImportRun, openingHoursOf, reviewImportRun } from "./sync";
import { cityPrefix, kmIds, transformEvent, transformVenues, type CityContext, type KmSnapshot, type KmVenue } from "./transform";

/**
 * Fixture: four real venues from src/db/seed/real/raw/khelomore.json plus its one tournament.
 *   2276 The Crossover Turf      box cricket, 60-minute slots, weekend peak
 *   3123 Pickle Co - Civil Lines pickleball, 30-minute slots (prices doubled to hourly)
 *   2224 The Pickle Club         no slot grid on the sample dates → grid from listed hours and min/max price
 *   2984 Axlrate (go-karting)    edited: its only court's sport set to "Bowling" → no bookable courts
 *        (no venue in the current raw file is dropped by the rules, so this case is derived)
 */
const fixture: KmSnapshot = JSON.parse(readFileSync(new URL("../../../test/fixtures/khelomore-sample.json", import.meta.url), "utf8"));
const clone = (): KmSnapshot => structuredClone(fixture);
const NOW = new Date("2026-12-07T06:00:00Z");

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

/** A fake KheloMore GraphQL endpoint serving a snapshot. Counts calls; can fail the first N of an operation. */
function fakeApi(snap: KmSnapshot, opts: { failFirst?: Record<string, number>; otherCityVenue?: boolean } = {}) {
  const calls: string[] = [];
  const failures = { ...opts.failFirst };
  const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const { operationName, variables } = JSON.parse(String(init?.body));
    calls.push(operationName);
    if (failures[operationName]) {
      failures[operationName]--;
      return new Response("busy", { status: 503 });
    }
    const json = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
    switch (operationName) {
      case "availableVenues": {
        const results = snap.venues.map((v) => ({ id: v.id, name: v.name, cityName: "Nagpur" }));
        if (opts.otherCityVenue) results.push({ id: 424242, name: "Elsewhere", cityName: "Pune" });
        return json({ availableVenues: { data: { meta: { recordCount: results.length, page: variables.input.page }, results } } });
      }
      case "Venues": {
        const v = snap.venues.find((x) => x.id === variables.ids[0]);
        if (!v) return json({ venues: [] });
        const { slots: _slots, ...rest } = v;
        void _slots;
        return json({ venues: [rest] });
      }
      case "TimeSlots": {
        const v = snap.venues.find((x) => x.properties?.some((p) => p.id === variables.propertyId))!;
        const kind = variables.date === snap.sampleDates.weekday ? "weekday" : "weekend";
        return json({ timeSlots: v.slots[`${variables.propertyId}:${kind}`] ?? [] });
      }
      case "getListOfEvents":
        return json({ getListOfEvents: { count: snap.events.length, eventList: variables.input.city === 7 && !variables.input.activity ? snap.events.map((e) => ({ id: e.id })) : [] } });
      case "getEventDetailById": {
        const { tickets: _t, ...e } = snap.events.find((x) => x.id === variables.id)!;
        void _t;
        return json({ getEventDetailById: e });
      }
      case "getListOfEventsTicketByEventId":
        return json({ getListOfEventsTicketByEventId: snap.events.find((x) => x.id === variables.id)!.tickets });
    }
    return new Response("{}", { status: 400 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}
const noSleep = async () => {};

// ---------------------------------------------------------------------------
// Pure: transform and client
// ---------------------------------------------------------------------------

const nagpurCtx: CityContext = {
  id: "c_nagpur", slug: "nagpur", name: "Nagpur", lat: 21.1458, lng: 79.0882,
  areas: [
    { id: "a_nagpur_civil-lines", cityId: "c_nagpur", slug: "civil-lines", name: "Civil Lines", lat: 21.1594, lng: 79.0767 },
    { id: "a_nagpur_sitabuldi", cityId: "c_nagpur", slug: "sitabuldi", name: "Sitabuldi", lat: 21.1438, lng: 79.0821 },
  ],
};

describe("transform (port of build.mjs)", () => {
  const { venues, dropped } = transformVenues(fixture, nagpurCtx);
  const byId = (id: number) => venues.find((v) => v.sourceId === id)!;

  it("keeps bookable venues with the CLI's ids and drops one with no bookable courts", () => {
    expect(venues.map((v) => v.venue.id).sort()).toEqual(["v_ngp_km2224", "v_ngp_km2276", "v_ngp_km3123"]);
    expect(dropped).toEqual([{ sourceId: 2984, name: "Axlrate By Halfftime - Go Carting", reasons: ["no bookable courts", 'Go Carting: sport "Bowling" isn\'t one we list'] }]);
    const turf = byId(2276);
    expect(turf.host).toMatchObject({ id: "h_ngp_the-crossover-turf", type: "venue", userId: null, status: "approved", claimed: true });
    expect(turf.resources).toEqual([expect.objectContaining({ id: "r_ngp_km7608", venueId: "v_ngp_km2276", sport: "box-cricket", slotLengthMins: 60, indoor: false })]);
    expect(turf.rules).toEqual([
      expect.objectContaining({ id: "sr_r_ngp_km7608", resourceId: "r_ngp_km7608", openMins: 360, closeMins: 1440, priceBase: 1300, pricePeak: 1600, peak: [{ days: [0, 6], fromMins: 960, toMins: 1440 }] }),
    ]);
    expect(turf.venue).toMatchObject({ templateId: "tpl_court_60", sports: ["box-cricket"], status: "live", featuredRank: null, slug: "the-crossover-turf-sitabuldi" });
  });

  it("doubles 30-minute slot prices to hourly and picks the 30-minute template", () => {
    const pc = byId(3123);
    expect(pc.venue.templateId).toBe("tpl_court_30");
    expect(pc.venue.areaId).toBe("a_nagpur_civil-lines");
    expect(pc.resources[0].slotLengthMins).toBe(30);
    const raw = fixture.venues.find((v) => v.id === 3123)!.slots[`${pc.resources[0].id.replace("r_ngp_km", "")}:weekday`];
    expect(pc.rules[0].priceBase).toBe(Math.min(...raw.filter((s) => s.startTime >= "05:00").map((s) => Number(s.specialPrice || s.price) * 2)));
  });

  it("builds a grid from listed hours and min/max price when there are no slots (evening peak)", () => {
    const club = byId(2224);
    expect(club.notes).toEqual(["no slots on KheloMore, hours/prices from listing: Court 1"]);
    expect(club.rules[0]).toMatchObject({ openMins: 960, closeMins: 1440, priceBase: 500, pricePeak: 600 });
    expect(club.rules[0].peak).toEqual([
      { days: [1, 2, 3, 4, 5], fromMins: 1020, toMins: 1440 },
      { days: [0, 6], fromMins: 960, toMins: 1440 },
    ]);
  });

  it("is city-generic: ids, host copy and areas follow the city passed in", () => {
    const pune: CityContext = { id: "c_pune", slug: "pune", name: "Pune", lat: 18.52, lng: 73.85, areas: [{ id: "a_pune_kothrud", cityId: "c_pune", slug: "kothrud", name: "Kothrud", lat: 18.5, lng: 73.8 }] };
    expect(cityPrefix(pune)).toBe("pune");
    const out = transformVenues(fixture, pune).venues.find((v) => v.sourceId === 2276)!;
    expect(out.venue).toMatchObject({ id: "v_pune_km2276", cityId: "c_pune", areaId: "a_pune_kothrud" });
    expect(out.resources[0].id).toBe("r_pune_km7608");
    expect(out.host).toMatchObject({ id: "h_pune_the-crossover-turf", bio: "The Crossover Turf, Pune." });
    expect(kmIds(pune).sourceIdOf("v_pune_km2276")).toBe(2276);
    expect(kmIds(pune).sourceIdOf("v_ngp_km2276")).toBeNull();
  });

  it("maps a tournament with a null end time to a whole-day fallback, and skips ended ones", () => {
    const e = transformEvent(fixture.events[0], nagpurCtx, NOW);
    if ("reason" in e) throw new Error(e.reason);
    expect(fixture.events[0].endTime).toBeNull();
    expect(e.listing).toMatchObject({ id: "l_ngp_2f300c56", templateId: "tpl_competition", subcategoryId: "cat_competitions_tournaments", hostId: "h_ngp_the-pickle-hub" });
    expect(e.sessions).toEqual([expect.objectContaining({ startsAt: "2026-12-23T19:00:00+05:30", endsAt: "2026-12-27T23:00:00+05:30" })]);
    expect(e.tickets).toHaveLength(4);
    const noTimes = transformEvent({ ...fixture.events[0], startTime: null, endTime: null }, nagpurCtx, NOW);
    expect("sessions" in noTimes && noTimes.sessions[0]).toMatchObject({ startsAt: "2026-12-23T09:00:00+05:30" });
    expect(transformEvent(fixture.events[0], nagpurCtx, new Date("2027-01-10T00:00:00Z"))).toMatchObject({ reason: "already ended" });
  });

  it("opening hours for the linked place", () => {
    expect(openingHoursOf({ open: "06:00", close: "23:59" })?.[0]).toEqual({ day: 0, opens: "06:00", closes: "00:00" });
    expect(openingHoursOf({ open: null, close: "22:00" })).toBeNull();
  });
});

describe("client", () => {
  it("crawls a city with the CLI's headers, keeps only that city's venues and retries transient failures", async () => {
    const api = fakeApi(fixture, { otherCityVenue: true, failFirst: { Venues: 1 } });
    const progress: string[] = [];
    const sleep = vi.fn(noSleep);
    const snap = await crawlCity({ city: { slug: "nagpur", name: "Nagpur", lat: 21.1458, lng: 79.0882 }, fetch: api.fetch, sleep, now: NOW, eventCityIds: [6, 7], onProgress: (p) => void progress.push(p.step) });
    expect(snap.venues.map((v) => v.id).sort()).toEqual(fixture.venues.map((v) => v.id).sort());
    expect(api.calls).not.toContain(undefined);
    expect(api.calls.filter((c) => c === "Venues")).toHaveLength(fixture.venues.length + 1); // one retry
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(snap.failures).toEqual([]);
    expect(snap.events.map((e) => e.id)).toEqual([2349]);
    expect(snap.events[0].tickets).toHaveLength(4);
    expect(progress).toEqual(expect.arrayContaining(["listing", "venues", "events", "done"]));
    const init = (api.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    expect(init.headers).toMatchObject({ "x-km-app-name": " PNP2", "x-km-app-version": "1.0", referer: "https://www.khelomore.com/sports-venues/nagpur" });
    // The same grids come back, so the transform agrees with the fixture's.
    expect(transformVenues(snap, nagpurCtx).venues.map((v) => v.rules)).toEqual(transformVenues(fixture, nagpurCtx).venues.map((v) => v.rules));
  });

  it("records a court's failed slot calls instead of silently treating them as empty", async () => {
    const api = fakeApi(fixture, { failFirst: { TimeSlots: 3 } });
    const snap = await crawlCity({ city: { slug: "nagpur", name: "Nagpur", lat: 21, lng: 79 }, fetch: api.fetch, sleep: noSleep, now: NOW, events: false });
    expect(snap.failures).toEqual([expect.objectContaining({ step: "slots", venueId: fixture.venues[0].id })]);
  });

  it("doesn't retry GraphQL errors", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: "bad query" }] }), { status: 200 }));
    await expect(kmClient({ fetch: fetch as unknown as typeof globalThis.fetch, sleep: noSleep }).gql("X", "q", {})).rejects.toThrow("X: bad query");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Database: runs, review, apply, claims
// ---------------------------------------------------------------------------

setupTestDb(NOW);
let city: City;
let admin: User;
beforeAll(async () => {
  city = (await repo.cities.bySlug("nagpur"))!;
  admin = await makeUser({ role: "admin" });
});

/** A finished run holding `snap` (as if fetched). */
async function doneRun(snap: KmSnapshot) {
  const run = await repo.importRuns.insert({
    id: newId("imp"), source: "khelomore", cityId: city.id, status: "done", startedBy: admin.id, startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(),
    progress: null, error: null, summary: { fetched: { venues: snap.venues.length, events: snap.events.length, failures: 0 }, applies: [] },
  });
  await repo.importRuns.update(run.id, { snapshot: encodeSnapshot(snap) });
  return run;
}

/** Fixture plus a brand-new venue (a copy of the turf under another KheloMore id). */
function withNewVenue(snap = clone(), id = 990001, name = "Testfield Arena") {
  const turf = structuredClone(snap.venues.find((v) => v.id === 2276)!) as KmVenue;
  const pid = turf.properties![0].id;
  turf.id = id;
  turf.name = name;
  turf.properties![0].id = id * 10;
  turf.slots = { [`${id * 10}:weekday`]: turf.slots[`${pid}:weekday`], [`${id * 10}:weekend`]: turf.slots[`${pid}:weekend`] };
  snap.venues.push(turf);
  return snap;
}

describe("runs", () => {
  it("starts one run per source and city, fetches it in the background and stores the snapshot", async () => {
    const pune = (await repo.cities.bySlug("pune"))!;
    const run = await startImportRun({ source: "khelomore", cityId: pune.id, user: admin, now: new Date() });
    expect(run).toMatchObject({ status: "queued", startedBy: admin.id });
    expect(await err(startImportRun({ source: "khelomore", cityId: pune.id, user: admin }))).toMatchObject({ status: 409, code: "import_running" });
    // The fake API calls every venue "Nagpur"; Pune's crawl keeps none, so the run fails rather than reading as "everything missing".
    await executeImportRun(run.id, { fetch: fakeApi(fixture).fetch, sleep: noSleep, events: false });
    expect(await getImportRun(run.id)).toMatchObject({ status: "failed", error: expect.stringContaining("no venues for Pune") });

    const ngp = await startImportRun({ source: "khelomore", cityId: city.id, user: admin, now: new Date() });
    await executeImportRun(ngp.id, { fetch: fakeApi(fixture).fetch, sleep: noSleep, eventCityIds: [7] });
    const done = await getImportRun(ngp.id);
    expect(done).toMatchObject({ status: "done", progress: { step: "done" }, summary: { fetched: { venues: 4, events: 1, failures: 0 } } });
    expect(done).not.toHaveProperty("snapshot");
    expect((await runSnapshot(done)).venues).toHaveLength(4);
    expect((await listImportRuns({ cityId: city.id }))[0].id).toBe(ngp.id);
  });

  it("lets only one of two simultaneous starts through", async () => {
    const mumbai = (await repo.cities.bySlug("mumbai"))!;
    const results = await Promise.allSettled([0, 1, 2].map(() => startImportRun({ source: "khelomore", cityId: mumbai.id, user: admin })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected").map((r) => ((r as PromiseRejectedResult).reason as ServiceError).status)).toEqual([409, 409]);
  });

  it("marks runs stuck for over 30 minutes as failed and allows a new start", async () => {
    const mumbai = (await repo.cities.bySlug("mumbai"))!;
    const [stuck] = await repo.importRuns.active("khelomore", mumbai.id);
    await repo.importRuns.update(stuck.id, { status: "running", startedAt: new Date(Date.now() - STALE_RUN_MS - 60_000).toISOString() });
    const fresh = await startImportRun({ source: "khelomore", cityId: mumbai.id, user: admin });
    expect(fresh.status).toBe("queued");
    expect(await getImportRun(stuck.id)).toMatchObject({ status: "failed", error: expect.stringContaining("30 minutes") });
    // A recent running one isn't touched.
    expect(await getImportRun(fresh.id)).toMatchObject({ status: "queued" });
  });
});

describe("review and apply", () => {
  it("classifies new, changed, unchanged, missing at source and dropped", async () => {
    const snap = withNewVenue();
    // Prices at Pickle Co go up.
    const pc = snap.venues.find((v) => v.id === 3123)!;
    for (const k of Object.keys(pc.slots)) pc.slots[k] = pc.slots[k].map((s) => ({ ...s, price: Number(s.price) + 100, specialPrice: s.specialPrice ? Number(s.specialPrice) + 100 : s.specialPrice }));
    const run = await doneRun(snap);
    const r = await reviewImportRun(run.id, NOW);
    expect(r.new.map((x) => x.venueId)).toEqual(["v_ngp_km990001"]);
    expect(r.new[0]).toMatchObject({ defaultSelected: true, protected: false });
    const changedPc = r.changed.find((x) => x.sourceId === 3123)!;
    expect(changedPc.changes.map((c) => c.key)).toEqual(expect.arrayContaining(["prices", "place"]));
    expect(changedPc.changes.find((c) => c.key === "prices")!.label).toContain("→ ₹1200/₹1200");
    // Everything seeded from KheloMore but not in this 4-venue fetch is missing at source…
    expect(r.missing.find((m) => m.venueId === "v_ngp_km2013")).toMatchObject({ reason: "Not listed on KheloMore for this city any more", paused: false });
    // …and the go-karting venue we have is at the source but dropped by the rules.
    expect(r.dropped).toEqual([expect.objectContaining({ sourceId: 2984, inDb: true })]);
    expect(r.missing.find((m) => m.venueId === "v_ngp_km2984")!.reason).toContain("dropped by our rules");
    expect(r.events).toEqual([expect.objectContaining({ sourceId: 2349, state: "imported", listingId: "l_ngp_2f300c56" })]);
  });

  it("applies new and changed rows, links places, and a second apply changes nothing", async () => {
    const snap = withNewVenue(clone(), 990002, "Second Testfield");
    const run = await doneRun(snap);
    const before = await reviewImportRun(run.id, NOW);
    const pick = [...before.new, ...before.changed].filter((x) => x.defaultSelected).map((x) => x.sourceId);
    expect(pick).toContain(990002);
    const res = await applyImportRun(run.id, admin, { venues: pick }, NOW);
    expect(res.created.map((c) => c.venueId)).toContain("v_ngp_km990002");

    const v = (await repo.venues.byId("v_ngp_km990002"))!;
    const turfArea = (await repo.areas.byId((await repo.venues.byId("v_ngp_km2276"))!.areaId))!;
    expect(v).toMatchObject({ status: "live", hostId: "h_ngp_second-testfield", areaId: turfArea.id, slug: `second-testfield-${turfArea.slug}` });
    expect(await repo.venues.resources([v.id])).toHaveLength(1);
    const host = (await repo.hosts.byId(v.hostId))!;
    expect(host).toMatchObject({ claimed: true, userId: null, status: "approved" });
    const place = (await repo.places.byVenueIds([v.id])).get(v.id)!;
    expect(place).toMatchObject({ type: "sports", source: "khelomore", venueId: v.id, hostId: host.id, status: "unverified" });
    expect((await placesByCity("nagpur", { type: "sports" }, NOW)).places.some((p) => p.place.id === place.id)).toBe(true);
    // Existing seeded venues got their place too.
    expect((await repo.places.byVenueIds(["v_ngp_km2276"])).get("v_ngp_km2276")).toBeTruthy();

    const after = await reviewImportRun(run.id, NOW);
    expect(after.new).toEqual([]);
    expect(after.changed.filter((x) => !x.protected)).toEqual([]);
    const again = await applyImportRun(run.id, admin, { venues: pick }, NOW);
    expect(again.created).toEqual([]);
    expect(again.updated).toEqual([]);
    expect(again.skipped.every((s) => s.reason === "nothing to apply")).toBe(true);
    const saved = await getImportRun(run.id);
    expect((saved.summary!.applies as unknown[]).length).toBe(2);
  });

  it("never touches a claimed host's venue unless courts & prices are ticked, and then only those", async () => {
    // Someone claimed The Crossover Turf.
    const owner = await makeUser();
    const turf = (await repo.venues.byId("v_ngp_km2276"))!;
    await repo.members.insert({ id: newId("hm"), hostId: turf.hostId, userId: owner.id, phone: owner.phone, name: owner.name, role: "owner", status: "active", invitedBy: null, createdAt: NOW.toISOString(), scope: null });
    await repo.venues.update(turf.id, { name: "Crossover Turf (owner's name)", description: "Written by the owner." });

    const snap = clone();
    const raw = snap.venues.find((v) => v.id === 2276)!;
    for (const k of Object.keys(raw.slots)) raw.slots[k] = raw.slots[k].map((s) => ({ ...s, price: Number(s.price) + 200, specialPrice: s.specialPrice ? Number(s.specialPrice) + 200 : s.specialPrice }));
    const run = await doneRun(snap);
    const row = (await reviewImportRun(run.id, NOW)).changed.find((x) => x.sourceId === 2276)!;
    expect(row).toMatchObject({ protected: true, defaultSelected: false });
    expect(row.changes.map((c) => c.key)).toEqual(["prices"]);
    expect(row.ignored.map((c) => c.key)).toEqual(expect.arrayContaining(["name", "details"]));

    const skipped = await applyImportRun(run.id, admin, { venues: [2276] }, NOW);
    expect(skipped.skipped[0].reason).toContain("is claimed");
    expect((await repo.venues.slotRules(["r_ngp_km7608"]))[0].priceBase).toBe(1300);

    const applied = await applyImportRun(run.id, admin, { venues: [2276], allowProtected: [2276] }, NOW);
    expect(applied.updated.map((u) => u.venueId)).toEqual(["v_ngp_km2276"]);
    expect((await repo.venues.slotRules(["r_ngp_km7608"]))[0].priceBase).toBe(1500);
    expect(await repo.venues.byId(turf.id)).toMatchObject({ name: "Crossover Turf (owner's name)", description: "Written by the owner." });
  });

  it("pauses a venue that's missing at source (draft + hidden place), never deletes it", async () => {
    const run = await doneRun(clone());
    const r = await reviewImportRun(run.id, NOW);
    const smash = r.missing.find((m) => m.venueId === "v_ngp_km2013")!;
    expect(smash.paused).toBe(false);
    // Give it a linked place (as an earlier apply would have).
    const iso = NOW.toISOString();
    const place = await repo.places.insert({
      id: newId("pl_t"), hostId: (await repo.venues.byId(smash.venueId))!.hostId, cityId: city.id, areaId: null, slug: "smash-point-test", name: smash.name, type: "sports",
      address: null, postcode: null, lat: 21.14, lng: 79.08, phone: null, website: null, email: null, instagram: null, openingHours: null, priceRange: null, cuisines: [],
      tags: [], media: [], description: null, venueId: smash.venueId, status: "unverified", source: "khelomore", fsqPlaceId: null, fsqCategories: [], fsqRefreshedAt: null,
      googlePlaceId: null, googleBusinessStatus: null, googleCheckedAt: null, createdAt: iso, updatedAt: iso,
    });
    const res = await applyImportRun(run.id, admin, { venues: [], pause: [smash.venueId] }, NOW);
    expect(res.paused).toEqual([{ venueId: "v_ngp_km2013", name: smash.name, from: "live" }]);
    expect(await repo.venues.byId("v_ngp_km2013")).toMatchObject({ status: "draft" });
    expect((await repo.venues.listLive(city.id)).some((v) => v.id === "v_ngp_km2013")).toBe(false);
    expect((await repo.places.byId(place.id))!.status).toBe("hidden");
    expect((await reviewImportRun(run.id, NOW)).missing.find((m) => m.venueId === "v_ngp_km2013")!.paused).toBe(true);
    // It's listed again on KheloMore: the next review offers to bring it back, and applying shows the place again.
    const back = withNewVenue(clone(), 2013, smash.name);
    const backRun = await doneRun(back);
    const row = (await reviewImportRun(backRun.id, NOW)).changed.find((x) => x.sourceId === 2013)!;
    expect(row.changes.map((c) => c.key)).toEqual(expect.arrayContaining(["status", "place"]));
    await applyImportRun(backRun.id, admin, { venues: [2013] }, NOW);
    expect(await repo.venues.byId("v_ngp_km2013")).toMatchObject({ status: "live" });
    expect((await repo.places.byId(place.id))!.status).toBe("unverified");
    expect((await reviewImportRun(backRun.id, NOW)).changed.find((x) => x.sourceId === 2013)).toBeUndefined();
  });

  it("imports a tournament as a listing", async () => {
    const snap = clone();
    snap.events.push({ ...structuredClone(snap.events[0]), id: 990077, name: "Test Smash Cup" });
    const run = await doneRun(snap);
    const ev = (await reviewImportRun(run.id, NOW)).events.find((e) => e.sourceId === 990077)!;
    expect(ev.state).toBe("new");
    const res = await applyImportRun(run.id, admin, { venues: [], events: [990077] }, NOW);
    expect(res.events).toHaveLength(1);
    const l = (await repo.listings.byId(ev.listingId!))!;
    expect(l).toMatchObject({ status: "live", templateId: "tpl_competition", hostId: "h_ngp_the-pickle-hub" });
    expect(await repo.listings.sessions([l.id])).toHaveLength(1);
    expect((await reviewImportRun(run.id, NOW)).events.find((e) => e.sourceId === 990077)!.state).toBe("imported");
  });

  it("is superadmin-only", async () => {
    const run = await doneRun(clone());
    expect(await err(applyImportRun(run.id, await makeUser(), { venues: [3123] }, NOW))).toMatchObject({ status: 403 });
  });
});

describe("claiming imported venue hosts", () => {
  it("a KheloMore host (claimed flag set, no account, no members) can be claimed; one with a member can't", async () => {
    // Second Testfield was created by the apply test above: claimed = 1, userId null, no members.
    const host = (await repo.hosts.byId("h_ngp_second-testfield"))!;
    expect(host).toMatchObject({ claimed: true, userId: null });
    const claimant = await makeUser();
    const page = await claimPage(host.slug, claimant);
    expect(page.brand.claimed).toBe(false);
    expect(page.places).toHaveLength(1);
    const place = (await repo.places.listByHost(host.id))[0];
    expect((await placeBySlug("nagpur", place.slug, NOW)).claimable).toBe(true);

    const pdf = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% km claim\n").toString("base64")}`;
    const claim = await submitClaimDocuments(claimant, { brand: host.slug, placeId: place.id, message: "I run it", documents: [{ kind: "gst", fileName: "gst.pdf", data: pdf }] }, NOW);
    await approveClaim(claim.id, admin.id, null, NOW);
    expect(await repo.hosts.byId(host.id)).toMatchObject({ claimed: true, userId: claimant.id, status: "approved" });
    expect((await repo.members.listByHost(host.id)).map((m) => [m.userId, m.role])).toEqual([[claimant.id, "owner"]]);
    expect((await placeBySlug("nagpur", place.slug, NOW)).claimable).toBe(false);

    // Now it has an owner: claiming again is a conflict, and the importer treats it as protected.
    expect(await err(submitClaimDocuments(await makeUser(), { brand: host.slug, placeId: place.id, message: "", documents: [{ kind: "gst", fileName: "g.pdf", data: pdf }] }, NOW))).toMatchObject({
      status: 409,
      code: "already_claimed",
    });
    const run = await doneRun(withNewVenue(clone(), 990002, "Second Testfield"));
    expect((await reviewImportRun(run.id, NOW)).unchanged.find((x) => x.sourceId === 990002)?.protected).toBe(true);
  });

  it("a member added after a claim was filed blocks its approval", async () => {
    const run = await doneRun(withNewVenue(clone(), 990003, "Third Testfield"));
    await applyImportRun(run.id, admin, { venues: [990003] }, NOW);
    const host = (await repo.hosts.byId("h_ngp_third-testfield"))!;
    const pdf = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n").toString("base64")}`;
    const claim = await submitClaimDocuments(await makeUser(), { brand: host.slug, message: "", documents: [{ kind: "gst", fileName: "g.pdf", data: pdf }] }, NOW);
    const invitee = await makeUser();
    await repo.members.insert({ id: newId("hm"), hostId: host.id, userId: null, phone: invitee.phone, name: null, role: "manager", status: "invited", invitedBy: null, createdAt: NOW.toISOString(), scope: null });
    expect(await err(approveClaim(claim.id, admin.id, null, NOW))).toMatchObject({ status: 409, code: "already_claimed" });
  });
});
