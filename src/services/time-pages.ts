import "server-only";
import { onCategoryPage } from "@/lib/event-groups";
import type { City, ListingCard } from "@/contracts";
import { repo } from "@/repositories";
import { addDays, fromISO, todayIST, weekdayOf } from "@/lib/time";
import { SITE_NAME } from "@/lib/utils";
import { allCards, MIN_INDEXABLE } from "./discover";

/**
 * Time-based landing pages: "/{city}/today", "/{city}/this-weekend", "/{city}/whats-on/december-2026",
 * "/{city}/{category}/december-2026". Pure helpers (windows, month slugs, filtering, titles) are
 * exported for tests; loaders return null when the page shouldn't exist (the route then 404s).
 */

export type TimeWindow = "today" | "tomorrow" | "this-weekend" | "this-week";
export const TIME_WINDOWS: TimeWindow[] = ["today", "tomorrow", "this-weekend", "this-week"];

/** City-wide month pages live under this prefix ("events" is a category slug, so it can't be used). */
export const MONTH_PREFIX = "whats-on";
/** Month pages exist from this many months back (archive)… */
export const MONTH_PAST_LIMIT = 12;
/** …to this many months ahead; further out is a 404. */
export const MONTH_FUTURE_LIMIT = 6;
/** Months listed in the sitemap: the current one plus this many ahead. */
const SITEMAP_MONTHS_AHEAD = 2;

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_RE = new RegExp(`^(${MONTH_NAMES.join("|")})-(\\d{4})$`);
const pad = (n: number) => String(n).padStart(2, "0");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Entry = Awaited<ReturnType<typeof allCards>>["entries"][number];

// ---------------------------------------------------------------------------------------------
// Time windows

export const isTimeWindow = (s: string): s is TimeWindow => (TIME_WINDOWS as string[]).includes(s);

/**
 * The IST dates a window covers, ascending and contiguous. "this-weekend" is the coming Fri–Sun
 * (from today if we're already in it: on Saturday it's Sat–Sun, on Sunday just Sunday), so the
 * title's date range is always one run. Note this differs from search's `?when=weekend`, which on a
 * Sunday also includes the following Fri/Sat.
 */
export function windowDates(w: TimeWindow, now = new Date()): string[] {
  const today = todayIST(now);
  switch (w) {
    case "today":
      return [today];
    case "tomorrow":
      return [addDays(today, 1)];
    case "this-week":
      return Array.from({ length: 7 }, (_, i) => addDays(today, i));
    case "this-weekend": {
      const wd = weekdayOf(today);
      if (wd === 0) return [today];
      if (wd === 6) return [today, addDays(today, 1)];
      const fri = addDays(today, 5 - wd); // Mon–Fri → this Friday (today when it's Friday)
      return [fri, addDays(fri, 1), addDays(fri, 2)];
    }
  }
}

/** "Dec 6", "Dec 11–13", "Dec 31–Jan 2" for an ascending, contiguous run of dates. */
export function formatDateRun(ymds: string[]): string {
  const part = (ymd: string) => ({ m: MONTH_SHORT[Number(ymd.slice(5, 7)) - 1], d: String(Number(ymd.slice(8, 10))) });
  const a = part(ymds[0]);
  if (ymds.length === 1) return `${a.m} ${a.d}`;
  const b = part(ymds[ymds.length - 1]);
  return a.m === b.m ? `${a.m} ${a.d}–${b.d}` : `${a.m} ${a.d}–${b.m} ${b.d}`;
}

const WINDOW_PHRASE: Record<TimeWindow, string> = { today: "today", tomorrow: "tomorrow", "this-weekend": "this weekend", "this-week": "this week" };
export const WINDOW_LABEL: Record<TimeWindow, string> = { today: "Today", tomorrow: "Tomorrow", "this-weekend": "This weekend", "this-week": "This week" };

/** "Events in Nagpur this weekend (Dec 11–13)" */
export function windowTitle(cityName: string, w: TimeWindow, dates: string[]) {
  return `Events in ${cityName} ${WINDOW_PHRASE[w]} (${formatDateRun(dates)})`;
}

/** Events with a session in the window plus venues (open every day); events first, soonest first. */
export function windowEntries(entries: Entry[], dates: string[]): Entry[] {
  const want = new Set(dates);
  return entries
    .filter((e) => e.dates === "always" || [...e.dates].some((d) => want.has(d)))
    .sort((a, b) => {
      if (a.card.kind !== b.card.kind) return a.card.kind === "event" ? -1 : 1;
      const fa = a.dates === "always" ? "" : [...a.dates].filter((d) => want.has(d)).sort()[0];
      const fb = b.dates === "always" ? "" : [...b.dates].filter((d) => want.has(d)).sort()[0];
      return fa.localeCompare(fb) || (a.card.startsAt ?? "").localeCompare(b.card.startsAt ?? "") || (a.featuredRank ?? 99) - (b.featuredRank ?? 99);
    });
}

// ---------------------------------------------------------------------------------------------
// Months

export interface MonthInfo {
  year: number;
  /** 1–12 */
  month: number;
  /** "december-2026" */
  slug: string;
  /** "December 2026" */
  label: string;
  /** "Dec 2026" */
  short: string;
  /** "December" */
  name: string;
  first: string;
  last: string;
  /** Months from the current IST month: 0 = this month, -1 = last month, 2 = two ahead. */
  offset: number;
  status: "past" | "current" | "future";
  prev: string | null;
  next: string | null;
}

/** "december-2026" → { year: 2026, month: 12 }; anything else (case, padding, "dec") → null. */
export function parseMonthSlug(slug: string): { year: number; month: number } | null {
  const m = MONTH_RE.exec(slug);
  if (!m) return null;
  return { year: Number(m[2]), month: MONTH_NAMES.indexOf(m[1]) + 1 };
}

export const isMonthSlug = (s: string) => MONTH_RE.test(s);

export function monthSlug(year: number, month: number) {
  const idx = (((month - 1) % 12) + 12) % 12;
  const y = year + Math.floor((month - 1) / 12);
  return `${MONTH_NAMES[idx]}-${y}`;
}

export function currentMonthSlug(now = new Date()) {
  const t = todayIST(now);
  return monthSlug(Number(t.slice(0, 4)), Number(t.slice(5, 7)));
}

/** Month page info, or null when the slug isn't a month or is outside [-PAST_LIMIT, +FUTURE_LIMIT]. */
export function monthInfo(slug: string, now = new Date()): MonthInfo | null {
  const p = parseMonthSlug(slug);
  if (!p) return null;
  const t = todayIST(now);
  const offset = (p.year - Number(t.slice(0, 4))) * 12 + (p.month - Number(t.slice(5, 7)));
  if (offset > MONTH_FUTURE_LIMIT || offset < -MONTH_PAST_LIMIT) return null;
  const first = `${p.year}-${pad(p.month)}-01`;
  const last = addDays(`${p.month === 12 ? p.year + 1 : p.year}-${pad((p.month % 12) + 1)}-01`, -1);
  const name = cap(MONTH_NAMES[p.month - 1]);
  return {
    ...p,
    slug,
    name,
    label: `${name} ${p.year}`,
    short: `${MONTH_SHORT[p.month - 1]} ${p.year}`,
    first,
    last,
    offset,
    status: offset < 0 ? "past" : offset === 0 ? "current" : "future",
    prev: offset - 1 >= -MONTH_PAST_LIMIT ? monthSlug(p.year, p.month - 1) : null,
    next: offset + 1 <= MONTH_FUTURE_LIMIT ? monthSlug(p.year, p.month + 1) : null,
  };
}

/**
 * Events (never venues) with a date in the month, sorted by their first date in it.
 * `datesById` overrides an entry's (upcoming-only) dates, e.g. with every session for past months.
 */
export function monthEntries(entries: Entry[], info: Pick<MonthInfo, "first" | "last">, opts: { category?: string; datesById?: Map<string, Set<string>> } = {}): Entry[] {
  const firstIn = (e: Entry) => {
    const dates = opts.datesById?.get(e.card.id) ?? (e.dates === "always" ? null : e.dates);
    if (!dates) return null;
    return [...dates].filter((d) => d >= info.first && d <= info.last).sort()[0] ?? null;
  };
  return entries
    .filter((e) => e.card.kind === "event" && (!opts.category || onCategoryPage(e.card.categorySlug, opts.category)))
    .map((e) => ({ e, d: firstIn(e) }))
    .filter((x): x is { e: Entry; d: string } => x.d !== null)
    .sort((a, b) => a.d.localeCompare(b.d) || (a.e.card.startsAt ?? "").localeCompare(b.e.card.startsAt ?? ""))
    .map((x) => x.e);
}

/**
 * City-wide: "Events in Nagpur in December 2026", archive: "What was on in Nagpur, Nov 2026".
 * With a category, `base` is its categoryTitle ("Workshops in Nagpur") → "Workshops in Nagpur in December 2026".
 */
export function monthTitle(cityName: string, info: MonthInfo, base?: string) {
  if (!base) return info.status === "past" ? `What was on in ${cityName}, ${info.short}` : `Events in ${cityName} in ${info.label}`;
  return info.status === "past" ? `${base}: what was on in ${info.short}` : `${base} in ${info.label}`;
}

export const clearsBar = (n: number) => n >= MIN_INDEXABLE;

// ---------------------------------------------------------------------------------------------
// Loaders

async function activeCity(slug: string) {
  const c = await repo.cities.bySlug(slug);
  return c?.active ? c : null;
}

/** Every session date (past ones too) of still-live listings, for archive months. */
async function allSessionDates(entries: Entry[]) {
  const ids = entries.filter((e) => e.card.kind === "event").map((e) => e.card.id);
  const out = new Map<string, Set<string>>();
  for (const s of await repo.listings.sessions(ids)) {
    const set = out.get(s.listingId) ?? new Set<string>();
    set.add(fromISO(s.startsAt).ymd);
    out.set(s.listingId, set);
  }
  return out;
}

export interface TimePage {
  city: City;
  path: string;
  title: string;
  description: string;
  items: ListingCard[];
  indexable: boolean;
}

export async function loadWindowPage(citySlug: string, w: TimeWindow, now = new Date()): Promise<(TimePage & { window: TimeWindow; dates: string[] }) | null> {
  const city = await activeCity(citySlug);
  if (!city) return null;
  const { entries } = await allCards(city, now);
  const dates = windowDates(w, now);
  const items = windowEntries(entries, dates).map((e) => e.card);
  const title = windowTitle(city.name, w, dates);
  const events = items.filter((c) => c.kind === "event").length;
  const venues = items.length - events;
  const what = [events && `${events} event${events === 1 ? "" : "s"}`, venues && `${venues} court${venues === 1 ? "" : "s"} and turf${venues === 1 ? "" : "s"}`].filter(Boolean).join(" plus ");
  return {
    city,
    window: w,
    dates,
    path: `/${city.slug}/${w}`,
    title,
    description: `${what || "What's on"} in ${city.name} ${WINDOW_PHRASE[w]} (${formatDateRun(dates)}): shows, workshops, meetups and more, with dates, prices and booking on ${SITE_NAME}.`,
    items,
    indexable: clearsBar(items.length),
  };
}

/**
 * A month page, city-wide or for one top-level category. Null (→ 404) for an unknown city, a month
 * out of range, an unknown or non-top-level category, or sports (courts have no month view).
 * `base` gives the category's title for a city name ("Workshops in Nagpur"), used in the page title.
 */
export async function loadMonthPage(
  citySlug: string,
  slug: string,
  opts: { category?: string; base?: (cityName: string) => string } = {},
  now = new Date(),
): Promise<(TimePage & { info: MonthInfo; category: { slug: string; name: string } | null }) | null> {
  const info = monthInfo(slug, now);
  if (!info) return null;
  const city = await activeCity(citySlug);
  if (!city) return null;
  let category: { slug: string; name: string } | null = null;
  if (opts.category) {
    const cat = (await repo.categories.list()).find((c) => c.parentId === null && c.slug === opts.category);
    if (!cat || cat.slug === "sports") return null;
    category = { slug: cat.slug, name: cat.name };
  }
  const { entries } = await allCards(city, now);
  const datesById = info.status === "past" ? await allSessionDates(entries) : undefined;
  const items = monthEntries(entries, info, { category: category?.slug, datesById }).map((e) => e.card);
  const title = monthTitle(city.name, info, opts.base?.(city.name));
  const n = items.length;
  const description =
    info.status === "past"
      ? `What was on in ${city.name} in ${info.label}${category ? ` (${category.name.toLowerCase()})` : ""}, and what's coming up next on ${SITE_NAME}.`
      : `${n ? `${n} ${n === 1 ? "thing" : "things"} to book` : "What's on"} in ${city.name} in ${info.label}${category ? ` (${category.name.toLowerCase()})` : ""}: dates, prices and booking on ${SITE_NAME}.`;
  return {
    city,
    info,
    category,
    path: category ? `/${city.slug}/${category.slug}/${info.slug}` : `/${city.slug}/${MONTH_PREFIX}/${info.slug}`,
    title,
    description,
    items,
    indexable: clearsBar(n),
  };
}

/** Paths for a city's time pages that clear the bar, from one allCards() result. */
export function indexableTimePaths(city: Pick<City, "slug">, entries: Entry[], topCategories: string[], now = new Date()) {
  const out: { path: string; priority: number }[] = [];
  for (const w of TIME_WINDOWS) {
    if (clearsBar(windowEntries(entries, windowDates(w, now)).length)) out.push({ path: `/${city.slug}/${w}`, priority: w === "this-weekend" ? 0.7 : 0.6 });
  }
  const current = monthInfo(currentMonthSlug(now), now)!;
  for (let i = 0; i <= SITEMAP_MONTHS_AHEAD; i++) {
    const info = monthInfo(monthSlug(current.year, current.month + i), now)!;
    const priority = i === 0 ? 0.6 : 0.5;
    if (clearsBar(monthEntries(entries, info).length)) out.push({ path: `/${city.slug}/${MONTH_PREFIX}/${info.slug}`, priority });
    for (const cat of topCategories) {
      if (cat === "sports") continue;
      if (clearsBar(monthEntries(entries, info, { category: cat }).length)) out.push({ path: `/${city.slug}/${cat}/${info.slug}`, priority: i === 0 ? 0.5 : 0.4 });
    }
  }
  return out;
}

/** For sitemap.ts: the time-window and month pages (current + next 2 months) that clear MIN_INDEXABLE. */
export async function timePageIndexablePaths(now = new Date()): Promise<{ path: string; priority: number }[]> {
  const cities = (await repo.cities.list()).filter((c) => c.active);
  const top = (await repo.categories.list()).filter((c) => c.parentId === null).map((c) => c.slug);
  const out: { path: string; priority: number }[] = [];
  for (const c of cities) {
    const { entries } = await allCards(c, now);
    out.push(...indexableTimePaths(c, entries, top, now));
  }
  return out;
}
