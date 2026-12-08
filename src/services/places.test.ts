import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { City } from "@/contracts";
import { repo } from "@/repositories";
import { setupTestDb } from "@/test/db";
import { adminBadges, adminOverview, listApplications } from "./admin";
import { allIndexablePaths, getHostProfile } from "./discover";
import { ServiceError } from "./errors";
import { adminPayouts } from "./payouts";
import { checkFsqRow, importFsqPlaces, parseCsv } from "./places-import";
import { brandInCity, brandWithLocations, newPlaceSlug, placeBySlug, placesByCity } from "./places";

const now = setupTestDb();
const csv = readFileSync(new URL("../test/fixtures/fsq-nagpur-sample.csv", import.meta.url), "utf8");

async function status(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return e.status;
    throw e;
  }
  return 200;
}

let city: City;
beforeAll(async () => {
  city = (await repo.cities.bySlug("nagpur"))!;
  expect(city).toBeTruthy();
});

describe("CSV parsing", () => {
  it("handles quoted commas, doubled quotes and the header", () => {
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(14);
    expect(rows[1].address).toBe('Shop 3, "Modi No. 2", Sitabuldi');
    expect(rows[1].fsq_category_labels).toBe("Dining and Drinking > Cafe, Coffee, and Tea House > Coffee Shop");
  });
});

describe("Foursquare import", () => {
  it("dry run plans without writing", async () => {
    const before = await repo.hosts.brandSummaries();
    const r = await importFsqPlaces({ csv, citySlug: "nagpur", dryRun: true, now });
    expect(r.rejects).toMatchObject({ closed: 1, flagged: 1, stale: 1, no_type: 1, too_far: 1, bad_postcode: 1, no_phone: 1, bad_phone: 1, near_duplicate: 1 });
    expect(r.accepted).toBe(5);
    expect(r.byType).toEqual({ cafe: 2, brewery: 1, temple: 2 });
    expect(r.places.created).toBe(5);
    expect(r.multiLocation).toEqual([expect.objectContaining({ brand: "Cafe Coffee Day", places: 2 })]);
    expect(await repo.hosts.brandSummaries()).toHaveLength(before.length);
    expect(await repo.places.byFsqIds(["t_ccd_1"])).toHaveProperty("size", 0);
  });

  it("imports chains as one unclaimed brand, everything else one brand per place", async () => {
    const r = await importFsqPlaces({ csv, citySlug: "nagpur", now });
    expect(r.places).toEqual({ created: 5, updated: 0, unchanged: 0 });
    expect(r.brands.created).toBe(4); // CCD (2 places), Testbrew, and each Hanuman Mandir on its own

    const placed = await repo.places.byFsqIds(["t_ccd_1", "t_ccd_2", "t_brew", "t_temple_1", "t_temple_2"]);
    const ccd1 = placed.get("t_ccd_1")!;
    const ccd2 = placed.get("t_ccd_2")!;
    expect(ccd1.hostId).toBe(ccd2.hostId);
    expect(ccd1).toMatchObject({ status: "unverified", source: "fsq", type: "cafe", phone: "+917122345678", website: "https://cafecoffeeday.com", postcode: "440010" });
    expect(ccd2.phone).toBe("+919823012345");
    expect(ccd1.slug).toMatch(/^cafe-coffee-day-/);
    expect(ccd1.slug).not.toBe(ccd2.slug);
    expect(placed.get("t_temple_1")!.hostId).not.toBe(placed.get("t_temple_2")!.hostId);
    const brew = placed.get("t_brew")!;
    expect(brew).toMatchObject({ type: "brewery", cuisines: ["Indian"], instagram: "testbrew", email: "hello@testbrew.example" });

    const brand = (await repo.hosts.byId(ccd1.hostId))!;
    expect(brand).toMatchObject({ claimed: false, userId: null, status: "pending", brandName: "Cafe Coffee Day", slug: "cafe-coffee-day" });
    expect(await repo.members.listByHost(brand.id)).toEqual([]);
  });

  it("is idempotent: re-running creates nothing", async () => {
    const hosts = (await repo.hosts.brandSummaries()).length;
    for (let i = 0; i < 2; i++) {
      const r = await importFsqPlaces({ csv, citySlug: "nagpur", now });
      expect(r.places).toEqual({ created: 0, updated: 0, unchanged: 5 });
      expect(r.brands.created).toBe(0);
    }
    expect((await repo.hosts.brandSummaries()).length).toBe(hosts);
    expect((await repo.places.listByCity(city.id)).filter((p) => p.fsqPlaceId?.startsWith("t_"))).toHaveLength(5);
  });

  it("refreshes Foursquare fields but never slugs, status or our own edits", async () => {
    const ccd = (await repo.places.byFsqIds(["t_ccd_1"])).get("t_ccd_1")!;
    const brew = (await repo.places.byFsqIds(["t_brew"])).get("t_brew")!;
    await repo.places.update(brew.id, { status: "verified", name: "Testbrew (edited)", description: "Our words." });
    const changed = csv.replace("0712 2345678,cafecoffeeday.com", "0712 2999999,cafecoffeeday.com").replace("9823011111", "9823011112");
    const r = await importFsqPlaces({ csv: changed, citySlug: "nagpur", now });
    expect(r.places.created).toBe(0);
    const ccdAfter = (await repo.places.byId(ccd.id))!;
    expect(ccdAfter).toMatchObject({ phone: "+917122999999", slug: ccd.slug, status: "unverified", hostId: ccd.hostId });
    const brewAfter = (await repo.places.byId(brew.id))!;
    expect(brewAfter).toMatchObject({ name: "Testbrew (edited)", description: "Our words.", status: "verified", phone: brew.phone, slug: brew.slug });
  });
});

describe("landmarks without a phone", () => {
  const row = (patch: Record<string, string>) => ({
    fsq_place_id: "t_lm", name: "Futala Lake", latitude: "21.1500", longitude: "79.0500", address: "", locality: "Nagpur", region: "Maharashtra",
    postcode: "440001", tel: "", website: "", email: "", instagram: "", facebook_id: "", fsq_category_labels: "Landmarks and Outdoors > Lake",
    date_created: "2020-01-01", date_refreshed: "2025-01-01", date_closed: "", unresolved_flags: "", ...patch,
  });

  it("parks, lakes, museums, galleries, temples and attractions don't need a phone", async () => {
    const areas = await repo.areas.listByCity(city.id);
    const labels = [
      "Landmarks and Outdoors > Lake", "Landmarks and Outdoors > Park", "Arts and Entertainment > Museum", "Arts and Entertainment > Art Gallery",
      "Community and Government > Spiritual Center > Hindu Temple", "Arts and Entertainment > Zoo",
    ];
    for (const l of labels) {
      const c = checkFsqRow(row({ fsq_category_labels: l }), city, areas);
      expect(typeof c, l).toBe("object");
      expect(c).toMatchObject({ phone: null });
    }
    // An unusable number on a landmark is dropped, not the landmark.
    expect(checkFsqRow(row({ tel: "1860 419 5555" }), city, areas)).toMatchObject({ type: "lake", phone: null });
    expect(checkFsqRow(row({ tel: "0712 2345678" }), city, areas)).toMatchObject({ phone: "+917122345678" });
  });

  it("everything else still needs one", async () => {
    const areas = await repo.areas.listByCity(city.id);
    expect(checkFsqRow(row({ fsq_category_labels: "Sports and Recreation > Gym and Studio > Gym" }), city, areas)).toBe("no_phone");
    expect(checkFsqRow(row({ fsq_category_labels: "Dining and Drinking > Restaurant", tel: "1860 419 5555" }), city, areas)).toBe("bad_phone");
  });

  it("two phoneless landmarks of one name aren't near-duplicates just for sharing no phone", async () => {
    const two = [
      "fsq_place_id,name,latitude,longitude,tel,postcode,fsq_category_labels,date_refreshed",
      "t_lm_a,Ambazari Garden Test,21.1300,79.0400,,440033,Landmarks and Outdoors > Park,2025-01-01",
      // ~200 m away: past a third of NEAR_DUPLICATE_KM, so only a shared phone would merge them.
      "t_lm_b,Ambazari Garden Test,21.1318,79.0400,,440033,Landmarks and Outdoors > Park,2025-01-01",
    ].join("\n");
    const r = await importFsqPlaces({ csv: two, citySlug: "nagpur", dryRun: true, now });
    expect(r.accepted).toBe(2);
    expect(r.rejects.near_duplicate).toBeUndefined();
  });
});

describe("unclaimed brands stay out of host lists", () => {
  it("are left out of hosts.list() unless asked for", async () => {
    const ccd = (await repo.hosts.bySlug("cafe-coffee-day"))!;
    expect(ccd.claimed).toBe(false);
    expect((await repo.hosts.list()).some((h) => h.id === ccd.id)).toBe(false);
    expect((await repo.hosts.list()).every((h) => h.claimed === true)).toBe(true);
    expect((await repo.hosts.list({ includeUnclaimed: true })).some((h) => h.id === ccd.id)).toBe(true);
  });

  it("don't show up in admin queues, payouts, the sitemap or /b/<slug>", async () => {
    const unclaimed = new Set((await repo.hosts.brandSummaries()).filter((b) => !b.claimed).map((b) => b.id));
    expect(unclaimed.size).toBeGreaterThan(0);
    for (const tab of ["pending", "approved", "changes", "rejected", "kyc"] as const) {
      expect((await listApplications(tab)).items.some((h) => unclaimed.has(h.id))).toBe(false);
    }
    const badges = await adminBadges();
    const pendingReal = (await repo.hosts.list()).filter((h) => h.status === "pending").length;
    expect(badges.hosts).toBeGreaterThanOrEqual(pendingReal);
    expect((await adminOverview(now)).queues.applications).toBe(pendingReal);
    const payouts = await adminPayouts(now);
    expect(payouts.due.length).toBeGreaterThan(0); // so the check below isn't vacuous
    const payoutJson = JSON.stringify(payouts);
    for (const id of unclaimed) expect(payoutJson).not.toContain(id);
    expect((await allIndexablePaths(now)).some((p) => p.path === "/b/cafe-coffee-day")).toBe(false);
    expect(await status(getHostProfile("cafe-coffee-day", now))).toBe(404);
  });

  it("existing hosts read as claimed", async () => {
    const real = await repo.hosts.list();
    expect(real.length).toBeGreaterThan(0);
    expect(real.every((h) => h.claimed === true)).toBe(true);
  });
});

describe("place reads", () => {
  it("placeBySlug: the place, its brand, area, type and sibling locations", async () => {
    const ccd = (await repo.places.byFsqIds(["t_ccd_1"])).get("t_ccd_1")!;
    const p = await placeBySlug("nagpur", ccd.slug, now);
    expect(p.place.id).toBe(ccd.id);
    expect(p.brand).toMatchObject({ slug: "cafe-coffee-day", claimed: false });
    expect(p.brand).not.toHaveProperty("contactPhone");
    expect(p.type.slug).toBe("cafes");
    expect(p.schemaType).toBe("CafeOrCoffeeShop");
    expect(p.indexable).toBe(false);
    expect(p.otherLocations.map((o) => o.place.fsqPlaceId)).toEqual(["t_ccd_2"]);
    expect(await status(placeBySlug("nagpur", "no-such-place", now))).toBe(404);
  });

  it("placesByCity filters by type and leaves hidden places out", async () => {
    const cafes = await placesByCity("nagpur", { type: "cafe" }, now);
    expect(cafes.places.map((v) => v.place.fsqPlaceId).sort()).toEqual(["t_ccd_1", "t_ccd_2"]);
    const t2 = (await repo.places.byFsqIds(["t_ccd_2"])).get("t_ccd_2")!;
    await repo.places.update(t2.id, { status: "hidden" });
    expect((await placesByCity("nagpur", { type: "cafe" }, now)).places).toHaveLength(1);
    expect(await status(placeBySlug("nagpur", t2.slug, now))).toBe(404);
    await repo.places.update(t2.id, { status: "unverified" });
  });

  it("follows the indexability rule (verified + OPERATIONAL + recent check, or claimed)", async () => {
    const t1 = (await repo.places.byFsqIds(["t_ccd_1"])).get("t_ccd_1")!;
    await repo.places.update(t1.id, { status: "verified", googleBusinessStatus: "OPERATIONAL", googleCheckedAt: new Date(now.getTime() - 86_400_000).toISOString() });
    expect((await placeBySlug("nagpur", t1.slug, now)).indexable).toBe(true);
    await repo.places.update(t1.id, { googleCheckedAt: new Date(now.getTime() - 91 * 86_400_000).toISOString() });
    expect((await placeBySlug("nagpur", t1.slug, now)).indexable).toBe(false);
  });

  it("brandWithLocations / brandInCity group places by city; claiming keeps slugs and makes them indexable", async () => {
    const b = await brandWithLocations("cafe-coffee-day", now);
    expect(b.brand.claimed).toBe(false);
    expect(b.cities).toHaveLength(1);
    expect(b.cities[0].city.slug).toBe("nagpur");
    expect(b.cities[0].places).toHaveLength(2);
    expect(b.events).toEqual([]);
    const slugs = b.cities[0].places.map((v) => v.place.slug);

    const inCity = await brandInCity("cafe-coffee-day", "nagpur", now);
    expect(inCity.places).toHaveLength(2);
    const other = (await repo.cities.list()).find((c) => c.slug !== "nagpur")!;
    expect(await status(brandInCity("cafe-coffee-day", other.slug, now))).toBe(404);

    const host = (await repo.hosts.bySlug("cafe-coffee-day"))!;
    await repo.hosts.update(host.id, { claimed: true, status: "approved" });
    const claimed = await brandWithLocations("cafe-coffee-day", now);
    expect(claimed.brand.claimed).toBe(true);
    expect(claimed.indexable).toBe(true);
    expect(claimed.cities[0].places.map((v) => v.place.slug)).toEqual(slugs);
    expect(claimed.cities[0].places.every((v) => v.indexable)).toBe(true);
    // Rejected unclaimed brands disappear.
    const temple = (await repo.places.byFsqIds(["t_temple_1"])).get("t_temple_1")!;
    const templeBrand = (await repo.hosts.byId(temple.hostId))!;
    await repo.hosts.update(templeBrand.id, { status: "rejected" });
    expect(await status(brandWithLocations(templeBrand.slug, now))).toBe(404);
    expect(await status(placeBySlug("nagpur", temple.slug, now))).toBe(404);
  });

  it("newPlaceSlug avoids slugs already used in the city", async () => {
    const ccd = (await repo.places.byFsqIds(["t_ccd_1"])).get("t_ccd_1")!;
    const area = ccd.areaId ? await repo.areas.byId(ccd.areaId) : null;
    const s = await newPlaceSlug(city.id, "Cafe Coffee Day", area?.name);
    expect(s).not.toBe(ccd.slug);
    expect(s.startsWith(ccd.slug.replace(/-\d+$/, ""))).toBe(true);
  });
});
