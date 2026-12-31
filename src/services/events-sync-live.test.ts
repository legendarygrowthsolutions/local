import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rootDb } from "@/db/client";
import { setupTestDb } from "@/test/db";
import { syncEvents } from "./events-sync";

/**
 * The nightly run against pretend District and TicketWings sites: what gets removed, and what a missing or failing page
 * must never remove; and one party sold under two names.
 */
setupTestDb();

const DAY = 86_400_000;
const ymd = (d: Date) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const from = ymd(new Date());
const to = ymd(new Date(Date.now() + 60 * DAY));
const start = `${ymd(new Date(Date.now() + 10 * DAY))}T20:00:00+05:30`;

interface D { slug: string; name: string; price: number | null; venue?: string; address?: string; lat?: number; lng?: number; status?: string }
interface W { id: number; name: string; price: string; venue: string; lat: number; lng: number }
interface N { slug: string; name: string; venue: string; price: number | null; link: string }
const site = { ne: [] as N[], neBroken: "", listed: [] as D[], pages: {} as Record<string, D | number>, tw: [] as W[], twPages: {} as Record<number, string | number> };
const dUrl = (slug: string) => `https://www.district.in/events/${slug}`;
const ld = (x: unknown) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`;

function respond(url: string): Response {
  if (url === "https://www.nagpurevents.in") return new Response(`Showing ${site.ne.length} events ${site.ne.map((e) => `<a href="/events/${e.slug}">x</a>`).join("")}`);
  if (url.startsWith("https://www.nagpurevents.in/events/")) {
    const e = site.ne.find((x) => url.endsWith(`/${x.slug}`));
    if (!e || site.neBroken === e.slug) return new Response("", { status: 500 });
    return new Response(`${ld({ "@type": "Event", name: e.name, startDate: start, image: ["https://assets.nagpurevents.in/p.webp"], location: { name: e.venue }, offers: e.price === null ? undefined : { price: e.price } })}<a href="${e.link}">Book</a>`);
  }
  if (url.includes("ticketwings.in/api/"))
    return Response.json({ latestEvent: site.tw.map((e) => ({ eventDetailId: String(e.id), eventSlug: "x", eventName: e.name, eventCategoryName: "Concert", language: "", startDateTime: String(new Date(start).getTime() / 1000), durationMinutues: "1440", ticketPrice: e.price, isFree: "0", displayLocation: `${e.venue}, Nagpur`, ageRestrict: "All", locationList: [{ latitude: String(e.lat), longitude: String(e.lng) }] })) });
  if (url.includes("ticketwings.in/event/")) {
    const p = site.twPages[Number(url.match(/event\/(\d+)/)![1])] ?? 500;
    return typeof p === "number" ? new Response("", { status: p }) : new Response(`<title>${p} || TicketWings</title>`);
  }
  if (url.endsWith("upcoming-events-in-nagpur")) return new Response(ld({ "@type": "ItemList", itemListElement: site.listed.map((d) => ({ item: { url: dUrl(d.slug), name: `${d.name} Nagpur` } })) }));
  const p = site.pages[url.split("/events/")[1]];
  if (p === undefined) return new Response("", { status: 404 });
  if (typeof p === "number") return new Response("", { status: p });
  return new Response(ld({
    "@type": "Event", name: p.name, startDate: start, endDate: start.replace("T20", "T23"), eventStatus: p.status ?? "EventScheduled", organizer: { name: "SKY LITE" },
    location: { name: p.venue ?? "Some Hall", address: p.address ?? "Civil Lines, Nagpur", geo: { latitude: p.lat ?? 21.1391, longitude: p.lng ?? 79.0622 } },
    offers: p.price === null ? null : { offers: [{ name: "Entry", price: p.price, availability: "InStock" }] },
  }));
}

const anchor: D = { slug: "anchor", name: "Papon Concert", price: 500, lat: 21.12, lng: 79.05 };
const show = (d: D, listed = true) => { site.pages[d.slug] = d; if (listed) site.listed.push(d); };
const run = (prune: boolean | "confirmed" = "confirmed") => syncEvents(rootDb(), { from, to, dry: false, prune, only: ["district", "ticketwings"] });
const titles = async () => (await rootDb().selectFrom("listings").select("title").where("id", "like", "l_imp1_%").orderBy("title").execute()).map((l) => l.title);

beforeEach(async () => {
  Object.assign(site, { ne: [], neBroken: "", listed: [], pages: {}, tw: [], twPages: {} });
  vi.stubGlobal("fetch", vi.fn(async (u: string) => respond(String(u))));
  // The sync pauses between requests to be polite; there is nobody to be polite to here.
  const real = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (fn: () => void, n?: number) => real(fn, n === 250 ? 0 : n));
  for (const t of ["listingOffers", "ticketTypes", "listingSessions"] as const) await rootDb().deleteFrom(t).where("listingId", "like", "l_imp1_%").execute();
  await rootDb().deleteFrom("listings").where("id", "like", "l_imp1_%").execute();
  show(anchor);
});
afterEach(() => vi.unstubAllGlobals());

describe("removing events their source dropped", () => {
  it("removes a deleted and a cancelled District event, and keeps ones that are only unlisted, off sale or unreachable", async () => {
    const names = ["Deleted Gig", "Cancelled Gig", "Unlisted Gig", "Paused Gig", "Broken Gig"];
    const [del, can, unl, pau, bro] = names.map((name, i): D => ({ slug: name.toLowerCase().replace(" ", "-"), name: `${name.split(" ")[0]} Quartet`, price: 300, lat: 21.1 + i * 0.03 }));
    for (const d of [del, can, unl, pau, bro]) show(d);
    await run();
    expect(await titles()).toHaveLength(6);

    site.listed = [anchor];
    delete site.pages[del.slug];
    site.pages[can.slug] = { ...can, status: "EventCancelled" };
    site.pages[unl.slug] = { ...unl, price: 450 };
    site.pages[pau.slug] = { ...pau, price: null };
    site.pages[bro.slug] = 503;
    const r = await run();
    expect(r.removed.map((x) => [x.title, x.why]).sort()).toEqual([["Cancelled Quartet", "cancelled"], ["Deleted Quartet", "no longer listed"]]);
    expect(await titles()).toEqual(["Broken Quartet", "Papon Concert", "Paused Quartet", "Unlisted Quartet"]);
    expect(r.updated).toMatchObject([{ title: "Unlisted Quartet", changes: ["tickets"] }]); // still refreshed
    expect(r.notes.join(" ")).toMatch(/Paused Quartet.*page still up/);
    expect(r.notes.join(" ")).toMatch(/Broken Quartet.*couldn't check/);
  });

  it("removes a TicketWings event only when its page is empty", async () => {
    const w = (id: number, name: string, lat: number): W => ({ id, name, price: "200", venue: `Venue ${id}`, lat, lng: 79.1 });
    site.tw = [w(1, "Alpha Night", 21.1), w(2, "Bravo Night", 21.15), w(3, "Charlie Night", 21.2)];
    await run();
    site.tw = [site.tw[2]];
    site.twPages = { 1: "Ticketwings", 2: "Bravo Night" };
    expect((await run()).removed.map((x) => x.title)).toEqual(["Alpha Night"]);
    expect(await titles()).toEqual(["Bravo Night", "Charlie Night", "Papon Concert"]);
  });

  it("removes nothing when many vanish at once, when a source is down, or without prune", async () => {
    const many = Array.from({ length: 6 }, (_, i): D => ({ slug: `m${i}`, name: `${["Red", "Blue", "Green", "Black", "White", "Amber"][i]} Quartet`, price: 100, lat: 21.0 + i * 0.03 }));
    many.forEach((d) => show(d));
    await run();
    site.listed = [];
    site.pages = {};
    expect((await run()).removed).toEqual([]);
    site.listed = [anchor];
    site.pages = { anchor };
    expect((await run(false)).removed).toEqual([]);
    const r = await run();
    expect(r.removed).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/6 District events look removed at once/);
    expect((await run(true)).removed).toHaveLength(6); // the admin saw the preview
  });
});

describe("one party under two names", () => {
  const sky: D = { slug: "sky", name: "New Year's Eve 2027 – The Grand DJ Night | Skylite Lounge", price: 1500, venue: "Skylite Lounge", address: "4th Floor, Fortune Mall, Sitabuldi, Nagpur", lat: 21.14101, lng: 79.08162 };
  const blast: W = { id: 7, name: "31st Blast Under the Sky New Year Blast", price: "1,500", venue: "Fortune Mall", lat: 21.14089, lng: 79.08203 };

  it("folds the existing copy into one listing with both prices, and stays merged after a price change", async () => {
    // As it stands on the site today: two listings, made on different nights.
    show(sky);
    site.tw = [{ ...blast, price: "999" }];
    await run();
    expect(await titles()).toHaveLength(3);
    site.tw = [blast];
    const r = await run();
    expect(r.removed).toMatchObject([{ title: blast.name, why: "duplicate" }]);
    expect(await titles()).toEqual([sky.name, "Papon Concert"]);

    site.tw = [{ ...blast, price: "2,500" }];
    const again = await run();
    expect([again.added.length, again.removed.length]).toEqual([0, 0]);
    const offers = await rootDb().selectFrom("listingOffers").select(["source", "priceFrom"]).where("url", "like", "%ticketwings%").execute();
    expect(offers.map((o) => Number(o.priceFrom))).toEqual([250000]);
  });

  it("leaves all apart when one copy could match two events", async () => {
    show(sky);
    site.tw = [blast, { ...blast, id: 8, name: "Rooftop Countdown" }];
    expect((await run()).added).toHaveLength(4);
  });
});

describe("nagpurevents.in fills gaps", () => {
  const kite: N = { slug: "kite", name: "Kite Carnival 2.0 - Flying Festival", venue: "BAPS Mandir", price: 100, link: "https://ticketwings.in/event/1900/x?utm_source=ig" };
  const run2 = () => syncEvents(rootDb(), { from, to, dry: false, prune: "confirmed", only: ["district", "ticketwings", "nagpurevents"] });
  const n = (slug: string, name: string): N => ({ slug, name, venue: `${name} Place`, price: 200, link: `https://www.instagram.com/p/${slug}/` });
  const row = (title: string) => rootDb().selectFrom("listings").select(["id", "externalUrl", "tags", "media"]).where("title", "=", title).executeTakeFirst();

  it("adds only what is missing, with its poster, and hands over when the ticket site has the event", async () => {
    site.tw = [{ id: 5, name: "Alpha Night", price: "200", venue: "Beta Club", lat: 21.15, lng: 79.1 }];
    site.ne = [kite, { slug: "papon", name: "Papon Concert", venue: "Some Hall", price: 1, link: "https://www.instagram.com/p/z/" }, { ...n("free", "Dance Class"), price: null }];
    const r = await run2();
    expect(await titles()).toEqual(["Alpha Night", kite.name, "Papon Concert"]);
    expect(r.notes.join(" ")).toMatch(/no price: Dance Class/);
    const first = (await row(kite.name))!;
    expect(first.externalUrl).toBe("https://ticketwings.in/event/1900/x");
    expect(String(first.media)).toContain("https://assets.nagpurevents.in/p.webp");
    const papon = (await row("Papon Concert"))!;
    expect((await rootDb().selectFrom("listingOffers").select("source").where("listingId", "=", papon.id).execute()).map((o) => o.source)).toEqual(["district"]);

    site.tw.push({ id: 1900, name: "Kite Carnival 2.0", price: "150", venue: "BAPS Mandir", lat: 21.137, lng: 79.146 });
    await run2();
    const after = (await row(kite.name))!;
    expect(after.id).toBe(first.id);
    expect(String(after.tags)).toContain("ticketwings");

    // Out of TicketWings' feed again, but its page is up: stays TicketWings', and a further run changes nothing.
    site.tw.pop();
    site.twPages = { 1900: "Kite Carnival 2.0" };
    const again = await run2();
    expect([again.added.length, again.updated.length, again.removed.length]).toEqual([0, 0, 0]);
  });

  it("fills in the poster of an event added before posters were taken", async () => {
    site.ne = [n("yarn", "Yarn Circle")];
    await run2();
    await rootDb().updateTable("listings").set({ media: "[]" }).where("title", "=", "Yarn Circle").execute();
    expect((await run2()).updated.map((u) => u.changes)).toEqual([["poster"]]);
    expect(String((await row("Yarn Circle"))!.media)).toContain("https://assets.nagpurevents.in/p.webp");
    expect((await run2()).updated).toEqual([]);
  });

  it("removes an event the site took down, but not when a page couldn't be read", async () => {
    site.tw = [{ id: 5, name: "Alpha Night", price: "200", venue: "Beta Club", lat: 21.15, lng: 79.1 }];
    site.ne = [n("yarn", "Yarn Circle"), n("tote", "Tote Bags"), n("quiz", "Couch Quiz")];
    await run2();
    site.neBroken = "tote";
    site.ne = site.ne.slice(1);
    expect((await run2()).removed).toEqual([]);
    site.neBroken = "";
    expect((await run2()).removed.map((x) => x.title)).toEqual(["Yarn Circle"]);
  });
});
