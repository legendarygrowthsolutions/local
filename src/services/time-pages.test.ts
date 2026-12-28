import { describe, expect, it } from "vitest";
import type { ListingCard } from "@/contracts";
import { setupTestDb } from "@/test/db";
import { allCards, MIN_INDEXABLE } from "./discover";
import { repo } from "@/repositories";
import {
  clearsBar,
  currentMonthSlug,
  formatDateRun,
  indexableTimePaths,
  loadMonthPage,
  loadNewYearPage,
  loadWindowPage,
  monthEntries,
  monthInfo,
  monthSlug,
  monthTitle,
  newYearEdition,
  newYearEntries,
  newYearHome,
  newYearLink,
  parseMonthSlug,
  timePageIndexablePaths,
  windowDates,
  windowEntries,
  windowTitle,
} from "./time-pages";

// Noon IST on a given date.
const at = (ymd: string) => new Date(`${ymd}T12:00:00+05:30`);
const SUN = at("2026-12-06");

type Entry = Awaited<ReturnType<typeof allCards>>["entries"][number];
let n = 0;
function entry(dates: string[] | "always", over: Partial<ListingCard> = {}): Entry {
  const id = `x${++n}`;
  const venue = dates === "always";
  return {
    card: { id, kind: venue ? "venue" : "event", href: `/nagpur/${venue ? "v" : "e"}/${id}`, categorySlug: venue ? "sports" : "events", startsAt: venue ? null : `${(dates as string[])[0]}T19:00:00+05:30`, ...over } as ListingCard,
    dates: venue ? "always" : new Set(dates),
    featuredRank: null,
    hostId: "h_test",
    createdAt: "2026-01-01",
    text: "",
    areaSlug: "",
    subSlugs: [],
  };
}

describe("month slugs", () => {
  it("parses lowercase month-year only", () => {
    expect(parseMonthSlug("december-2026")).toEqual({ year: 2026, month: 12 });
    expect(parseMonthSlug("january-2027")).toEqual({ year: 2027, month: 1 });
    for (const bad of ["December-2026", "dec-2026", "december-26", "december2026", "2026-12", "comedy", "december-2026-x"]) expect(parseMonthSlug(bad)).toBeNull();
  });

  it("builds slugs across year boundaries", () => {
    expect(monthSlug(2026, 13)).toBe("january-2027");
    expect(monthSlug(2026, 0)).toBe("december-2025");
    expect(currentMonthSlug(SUN)).toBe("december-2026");
    // IST: 20:00 UTC on Nov 30 is already Dec 1 in India.
    expect(currentMonthSlug(new Date("2026-11-30T20:00:00Z"))).toBe("december-2026");
  });

  it("bounds months to 12 back and 6 ahead, with prev/next and day range", () => {
    const dec = monthInfo("december-2026", SUN)!;
    expect(dec).toMatchObject({ status: "current", offset: 0, first: "2026-12-01", last: "2026-12-31", label: "December 2026", prev: "november-2026", next: "january-2027" });
    expect(monthInfo("february-2027", SUN)).toMatchObject({ status: "future", first: "2027-02-01", last: "2027-02-28" });
    expect(monthInfo("november-2026", SUN)).toMatchObject({ status: "past", short: "Nov 2026" });
    expect(monthInfo("june-2027", SUN)).toMatchObject({ offset: 6, next: null });
    expect(monthInfo("july-2027", SUN)).toBeNull();
    expect(monthInfo("december-2025", SUN)).toMatchObject({ offset: -12, prev: null });
    expect(monthInfo("november-2025", SUN)).toBeNull();
  });

  it("titles", () => {
    expect(monthTitle("Nagpur", monthInfo("december-2026", SUN)!)).toBe("Events in Nagpur in December 2026");
    expect(monthTitle("Nagpur", monthInfo("november-2026", SUN)!)).toBe("What was on in Nagpur, Nov 2026");
    expect(monthTitle("Nagpur", monthInfo("december-2026", SUN)!, "Workshops in Nagpur")).toBe("Workshops in Nagpur in December 2026");
  });
});

describe("time windows", () => {
  it("this-weekend is one contiguous Fri–Sun run from today", () => {
    expect(windowDates("this-weekend", at("2026-12-07"))).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]); // Mon
    expect(windowDates("this-weekend", at("2026-12-11"))).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]); // Fri
    expect(windowDates("this-weekend", at("2026-12-12"))).toEqual(["2026-12-12", "2026-12-13"]); // Sat
    expect(windowDates("this-weekend", SUN)).toEqual(["2026-12-06"]); // Sun
  });

  it("today, tomorrow, this week", () => {
    expect(windowDates("today", SUN)).toEqual(["2026-12-06"]);
    expect(windowDates("tomorrow", SUN)).toEqual(["2026-12-07"]);
    expect(windowDates("this-week", SUN)).toHaveLength(7);
    expect(windowDates("this-week", at("2026-12-28")).at(-1)).toBe("2027-01-03");
  });

  it("formats date runs and titles", () => {
    expect(formatDateRun(["2026-12-06"])).toBe("Dec 6");
    expect(formatDateRun(["2026-12-11", "2026-12-12", "2026-12-13"])).toBe("Dec 11–13");
    expect(formatDateRun(windowDates("this-week", at("2026-12-28")))).toBe("Dec 28–Jan 3");
    expect(windowTitle("Nagpur", "this-weekend", windowDates("this-weekend", at("2026-12-10")))).toBe("Events in Nagpur this weekend (Dec 11–13)");
  });
});

describe("filtering and gating", () => {
  const sat = entry(["2026-12-12"]);
  const nextSat = entry(["2026-12-19"]);
  const jan = entry(["2027-01-09"], { categorySlug: "workshops" });
  const court = entry("always");

  it("windows list events only: no courts, no sports games", () => {
    const game = entry(["2026-12-12"], { categorySlug: "sports" });
    const got = windowEntries([court, game, nextSat, sat], windowDates("this-weekend", at("2026-12-10")));
    expect(got.map((e) => e.card.id)).toEqual([sat.card.id]);
  });

  it("months count events only and filter by category", () => {
    const dec = monthInfo("december-2026", SUN)!;
    expect(monthEntries([court, jan, nextSat, sat], dec).map((e) => e.card.id)).toEqual([sat.card.id, nextSat.card.id]);
    const janInfo = monthInfo("january-2027", SUN)!;
    expect(monthEntries([jan, sat], janInfo, { category: "workshops" })).toHaveLength(1);
    expect(monthEntries([jan, sat], janInfo, { category: "events" })).toHaveLength(0);
  });

  it("past months use the supplied session dates", () => {
    const nov = monthInfo("november-2026", SUN)!;
    expect(monthEntries([sat], nov)).toHaveLength(0);
    expect(monthEntries([sat], nov, { datesById: new Map([[sat.card.id, new Set(["2026-11-21", "2026-12-12"])]]) })).toHaveLength(1);
  });

  it("only pages with MIN_INDEXABLE items are listed; venues never make a time page", () => {
    expect(clearsBar(MIN_INDEXABLE)).toBe(true);
    expect(clearsBar(MIN_INDEXABLE - 1)).toBe(false);
    const courts = Array.from({ length: MIN_INDEXABLE }, () => entry("always"));
    expect(indexableTimePaths({ slug: "nagpur" }, courts, ["events", "sports"], SUN)).toEqual([]);

    const shows = Array.from({ length: MIN_INDEXABLE }, () => entry(["2027-01-16"]));
    const p2 = indexableTimePaths({ slug: "nagpur" }, shows, ["events", "sports"], SUN).map((p) => p.path);
    expect(p2).toEqual(["/nagpur/whats-on/january-2027", "/nagpur/events/january-2027"]);
    // Three months ahead is out of the sitemap even with enough on.
    const far = Array.from({ length: MIN_INDEXABLE }, () => entry(["2027-03-06"]));
    expect(indexableTimePaths({ slug: "nagpur" }, far, ["events"], SUN)).toEqual([]);
  });
});

describe("New Year", () => {
  const ist = (s: string) => new Date(`${s}:00+05:30`);

  it("is about the coming 31 December, and rolls over at 6 AM on 1 January", () => {
    expect(newYearEdition(ist("2026-12-28T12:00"))).toEqual({ eve: "2026-12-31", year: 2027 });
    expect(newYearEdition(ist("2027-01-01T02:00"))).toEqual({ eve: "2026-12-31", year: 2027 });
    expect(newYearEdition(ist("2027-01-01T06:00"))).toEqual({ eve: "2027-12-31", year: 2028 });
    expect(newYearEdition(ist("2027-01-02T12:00"))).toEqual({ eve: "2027-12-31", year: 2028 });
    expect(newYearEdition(ist("2027-07-01T12:00"))).toEqual({ eve: "2027-12-31", year: 2028 });
  });

  it("lists 31 December events only, and is linked and in the sitemap only with enough on", () => {
    const now = ist("2026-12-28T12:00");
    const parties = Array.from({ length: MIN_INDEXABLE }, () => entry(["2026-12-31"]));
    const others = [entry(["2026-12-30"]), entry(["2027-01-01"]), entry("always"), entry(["2026-12-31"], { categorySlug: "sports" })];
    expect(newYearEntries([...others, ...parties], now).map((e) => e.card.id)).toEqual(parties.map((p) => p.card.id));
    const has = (es: Entry[], at: Date) => indexableTimePaths({ slug: "nagpur" }, es, ["events"], at).some((p) => p.path === "/nagpur/new-year");
    expect(newYearLink("nagpur", parties, now)).toEqual({ href: "/nagpur/new-year", label: "New Year 2027", count: MIN_INDEXABLE });
    expect(has(parties, now)).toBe(true);
    expect(newYearLink("nagpur", [...others, ...parties.slice(1)], now)).toBeNull();
    expect(has([...others, ...parties.slice(1)], now)).toBe(false);
    expect(has(parties, ist("2027-01-01T07:00"))).toBe(false);
  });

  it("home section: from two events, posters first, gone after the night", () => {
    const now = ist("2026-12-28T12:00");
    const plain = entry(["2026-12-31"], { priceFrom: 900 });
    const poster = entry(["2026-12-31"], { priceFrom: 499, media: ["/media/a"] });
    expect(newYearHome("nagpur", [plain], now)).toBeNull();
    const h = newYearHome("nagpur", [plain, poster], now)!;
    expect(h).toMatchObject({ href: "/nagpur/new-year", year: 2027, count: 2, priceFrom: 499, countdown: "3 days to go" });
    expect(h.items.map((c) => c.id)).toEqual([poster.card.id, plain.card.id]);
    expect(newYearHome("nagpur", [plain, poster], ist("2027-01-01T07:00"))).toBeNull();
  });
});

describe("loaders (seeded db)", () => {
  const now = setupTestDb();

  it("New Year page: agrees with the sitemap, and 404s for an unknown city", async () => {
    const city = (await repo.cities.list()).find((c) => c.active)!;
    const page = (await loadNewYearPage(city.slug, now))!;
    expect(page.path).toBe(`/${city.slug}/new-year`);
    expect(page.title).toBe(`New Year Parties in ${city.name} ${page.year}: 31 December Events`);
    expect(page.indexable).toBe((await timePageIndexablePaths(now)).some((p) => p.path === page.path));
    if (!page.items.length) expect(page.faq).toEqual([]);
    expect(await loadNewYearPage("atlantis", now)).toBeNull();
  });

  it("window and month pages agree with the sitemap list", async () => {
    const paths = await timePageIndexablePaths(now);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(p.path).toMatch(/^\/[a-z-]+\/(today|tomorrow|this-weekend|this-week|new-year|[a-z-]+\/[a-z]+-\d{4})$/);
    expect(paths.some((p) => p.path.includes("/sports/"))).toBe(false);

    const city = (await repo.cities.list()).find((c) => c.active)!;
    const week = (await loadWindowPage(city.slug, "this-week", now))!;
    expect(week.path).toBe(`/${city.slug}/this-week`);
    expect(week.indexable).toBe(paths.some((p) => p.path === week.path));
    expect(week.items.length).toBe(new Set(week.items.map((c) => c.id)).size);

    const month = (await loadMonthPage(city.slug, currentMonthSlug(now), {}, now))!;
    expect(month.items.every((c) => c.kind === "event")).toBe(true);
    expect(month.indexable).toBe(paths.some((p) => p.path === month.path));
  });

  it("404s: unknown city, out-of-range month, sports or sub-category months", async () => {
    const city = (await repo.cities.list()).find((c) => c.active)!;
    expect(await loadWindowPage("atlantis", "today", now)).toBeNull();
    const t = monthInfo(currentMonthSlug(now), now)!;
    expect(await loadMonthPage(city.slug, monthSlug(t.year, t.month + 7), {}, now)).toBeNull();
    expect(await loadMonthPage(city.slug, currentMonthSlug(now), { category: "sports" }, now)).toBeNull();
    expect(await loadMonthPage(city.slug, currentMonthSlug(now), { category: "comedy" }, now)).toBeNull();
    const past = await loadMonthPage(city.slug, monthSlug(t.year, t.month - 1), { category: "events", base: (c) => `Shows & live events in ${c}` }, now);
    expect(past).toMatchObject({ category: { slug: "events" }, info: { status: "past" } });
    expect(past!.title).toMatch(/: what was on in /);
  });
});
