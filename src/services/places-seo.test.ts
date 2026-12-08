import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { repo } from "@/repositories";
import { setupTestDb } from "@/test/db";
import { importFsqPlaces } from "./places-import";
import { placeForListing, placesIndexablePaths } from "./places-seo";

const now = setupTestDb();
const csv = readFileSync(new URL("../test/fixtures/fsq-nagpur-sample.csv", import.meta.url), "utf8");

beforeAll(async () => {
  await importFsqPlaces({ csv, citySlug: "nagpur", now });
});

const paths = async () => (await placesIndexablePaths(now)).map((p) => p.path);

describe("placesIndexablePaths", () => {
  it("lists nothing while every place is unverified and unclaimed", async () => {
    expect((await paths()).filter((p) => p.includes("/p/") || p.startsWith("/b/") || p.includes("/places"))).toEqual([]);
  });

  it("lists verified places, their unclaimed brand and its city page; type lists need MIN_INDEXABLE", async () => {
    const ccd = (await repo.places.listByCity((await repo.cities.bySlug("nagpur"))!.id)).filter((p) => p.slug.startsWith("cafe-coffee-day"));
    expect(ccd).toHaveLength(2);
    for (const p of ccd) await repo.places.update(p.id, { status: "verified", googleBusinessStatus: "OPERATIONAL", googleCheckedAt: now.toISOString() });
    const got = await paths();
    for (const p of ccd) expect(got).toContain(`/nagpur/p/${p.slug}`);
    expect(got).toContain("/b/cafe-coffee-day");
    expect(got).toContain("/b/cafe-coffee-day/nagpur");
    // Two cafes are below the thin-content bar.
    expect(got).not.toContain("/nagpur/places/cafes");
    expect(got).not.toContain("/nagpur/places");
  });

  it("leaves claimed brand pages to allIndexablePaths (no duplicates)", async () => {
    const host = (await repo.hosts.bySlug("cafe-coffee-day"))!;
    await repo.hosts.update(host.id, { claimed: true, status: "approved" });
    const got = await paths();
    expect(got).not.toContain("/b/cafe-coffee-day");
    expect(got).toContain("/b/cafe-coffee-day/nagpur");
    expect(new Set(got).size).toBe(got.length);
  });
});

describe("placeForListing", () => {
  it("finds the host's own place by venue name or position", async () => {
    const nagpur = (await repo.cities.bySlug("nagpur"))!;
    const host = (await repo.hosts.bySlug("cafe-coffee-day"))!;
    const [p] = (await repo.places.listByHost(host.id)).filter((x) => x.cityId === nagpur.id);
    const id = `/nagpur/p/${p.slug}#place`;
    expect(await placeForListing({ hostId: host.id, cityId: nagpur.id, venueName: p.name, lat: 0, lng: 0 }, nagpur)).toMatch(new RegExp(`${id}$`));
    expect(await placeForListing({ hostId: host.id, cityId: nagpur.id, venueName: "Somewhere else", lat: p.lat + 0.0005, lng: p.lng }, nagpur)).toMatch(new RegExp(`${id}$`));
    expect(await placeForListing({ hostId: host.id, cityId: nagpur.id, venueName: "Somewhere else", lat: p.lat + 0.05, lng: p.lng }, nagpur)).toBeNull();
  });
});
