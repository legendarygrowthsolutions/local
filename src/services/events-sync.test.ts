import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { rootDb } from "@/db/client";
import { setupTestDb } from "@/test/db";
import { syncEvents } from "./events-sync";

/**
 * The sync, offline: BookMyShow and SortMyScene are read from export files, so two small fixtures are
 * enough to drive it. Covers what a wrong step would cost a buyer: which events are merged into one
 * listing, and which platforms that listing then links to.
 */
setupTestDb();
const dir = mkdtempSync(join(tmpdir(), "tonite-events-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const DAY = 86_400_000;
const ymd = (d: Date) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const from = ymd(new Date());
const to = ymd(new Date(Date.now() + 30 * DAY));
const day = ymd(new Date(Date.now() + 10 * DAY));
const at = (hhmm: string) => `${day}T${hhmm}:00+05:30`;
const HALL = { lat: 21.1391, lng: 79.0622 };

const bms = (slug: string, name: string, start: string, price: number, avail = "InStock") => ({
  url: `https://in.bookmyshow.com/events/${slug}/ET1`,
  events: [{ name, start, end: start.replace("T19", "T21"), loc: { name: "Deshpande Hall", addr: "Civil Lines, Nagpur", ...HALL }, offers: [["Gold", price, avail]], org: "Test Org" }],
});
const sms = (slug: string, name: string, start: string, priceFrom: number) => ({
  url: `https://sortmyscene.com/event/${slug}`,
  priceFrom,
  ld: { name, startDate: start, location: { name: "Deshpande Hall, Nagpur", address: "Civil Lines", geo: { latitude: HALL.lat + 0.0002, longitude: HALL.lng } } },
});
const RAGA_BMS = bms("raga-night", "Raga Night with Asha Rao", at("19:00"), 999);
const RAGA_SMS = sms("raga-night-asha-rao", "Raga Night ft. Asha Rao | Nagpur", at("19:00"), 799);
const STANDUP = bms("kiran-special", "Stand-up Special by Kiran", at("19:30"), 499);
const TECHNO = sms("techno-terrace", "Techno Terrace Party", at("19:30"), 300);
const OTHER = bms("other-show", "Winter Poetry Evening", `${ymd(new Date(Date.now() + 12 * DAY))}T19:00:00+05:30`, 200);

const write = (name: "bookmyshow" | "sortmyscene", events: unknown[]) => writeFileSync(join(dir, `${name}.json`), JSON.stringify({ source: name, events }));
const run = (only: ("bookmyshow" | "sortmyscene")[] = ["bookmyshow", "sortmyscene"]) => syncEvents(rootDb(), { from, to, dry: false, prune: false, only, dir });
const listings = () => rootDb().selectFrom("listings").select(["id", "title", "externalUrl"]).where("id", "like", "l_imp1_%").orderBy("title").execute();
const offers = async (listingId: string) =>
  (await rootDb().selectFrom("listingOffers").selectAll().where("listingId", "=", listingId).orderBy("source").execute()).map((o) => [o.source, o.priceFrom === null ? null : Number(o.priceFrom) / 100, Number(o.soldOut)]);
const raga = async () => (await listings()).find((l) => l.title.startsWith("Raga Night"))!;

describe("event sync: one listing per event, one offer per platform", () => {
  it("merges the same event from two platforms and keeps both links and prices", async () => {
    write("bookmyshow", [RAGA_BMS, STANDUP, OTHER]);
    write("sortmyscene", [RAGA_SMS, TECHNO]);
    const r = await run();
    expect(r.sources.map((s) => [s.source, s.status, s.events])).toEqual([["bookmyshow", "ok", 3], ["sortmyscene", "ok", 2]]);
    expect(r.duplicates).toMatchObject([{ kept: { url: RAGA_BMS.url }, dropped: { url: RAGA_SMS.url } }]);
    expect(r.multi).toEqual([{ title: "Raga Night with Asha Rao", platforms: ["BookMyShow", "SortMyScene"] }]);

    // Same hall, same evening, different shows: two listings, and a note asking for a look.
    expect((await listings()).map((l) => l.title)).toEqual(["Raga Night with Asha Rao", "Stand-up Special by Kiran", "Techno Terrace Party", "Winter Poetry Evening"]);
    expect(r.notes.join(" ")).toMatch(/Stand-up Special by Kiran.*Techno Terrace Party|Techno Terrace Party.*Stand-up Special by Kiran/);

    const l = await raga();
    expect(l.externalUrl).toBe(RAGA_BMS.url);
    expect(await offers(l.id)).toEqual([["bookmyshow", 999, 0], ["sortmyscene", 799, 0]]);
    const solo = (await listings()).find((x) => x.title === "Techno Terrace Party")!;
    expect(await offers(solo.id)).toEqual([["sortmyscene", 300, 0]]);
  });

  it("a second run with nothing changed writes nothing new", async () => {
    const before = await listings();
    const r = await run();
    expect([r.added.length, r.updated.length, r.removed.length]).toEqual([0, 0, 0]);
    expect(await listings()).toEqual(before);
    expect(await offers((await raga()).id)).toEqual([["bookmyshow", 999, 0], ["sortmyscene", 799, 0]]);
  });

  it("prices and sold-out follow each platform on the next run", async () => {
    write("bookmyshow", [bms("raga-night", "Raga Night with Asha Rao", at("19:00"), 1199, "SoldOut"), STANDUP, OTHER]);
    await run();
    expect(await offers((await raga()).id)).toEqual([["bookmyshow", 1199, 1], ["sortmyscene", 799, 0]]);
    write("bookmyshow", [RAGA_BMS, STANDUP, OTHER]);
    await run();
  });

  it("when the listing's own platform drops the event, the other platform takes the listing over", async () => {
    const id = (await raga()).id;
    write("bookmyshow", [STANDUP, OTHER]); // BookMyShow still answers, without this event
    const r = await run();
    expect(r.removed).toEqual([]);
    const l = await raga();
    expect(l.id).toBe(id);
    expect(l.externalUrl).toBe(RAGA_SMS.url);
    expect(await offers(id)).toEqual([["sortmyscene", 799, 0]]);
    expect(r.multi).toEqual([]);
  });

  it("a platform that wasn't asked this run keeps its offer", async () => {
    write("bookmyshow", [RAGA_BMS, STANDUP, OTHER]);
    await run();
    const id = (await raga()).id;
    expect(await offers(id)).toEqual([["bookmyshow", 999, 0], ["sortmyscene", 799, 0]]);
    write("sortmyscene", [sms("raga-night-asha-rao", "Raga Night ft. Asha Rao | Nagpur", at("19:00"), 699), TECHNO]);
    const r = await run(["sortmyscene"]);
    expect(await offers(id)).toEqual([["bookmyshow", 999, 0], ["sortmyscene", 699, 0]]);
    expect(r.multi).toMatchObject([{ platforms: ["BookMyShow", "SortMyScene"] }]);
    // And an export with no events at all is not taken as "everything was delisted".
    write("sortmyscene", []);
    await run(["sortmyscene"]);
    expect(await offers(id)).toEqual([["bookmyshow", 999, 0], ["sortmyscene", 699, 0]]);
  });
});
