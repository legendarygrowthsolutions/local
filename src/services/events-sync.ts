import "server-only";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { STANDARD_TICKET, type Listing, type Session, type TicketType } from "@/contracts";
import type { Db } from "@/db/client";
import * as M from "@/db/mappers";
import type * as T from "@/db/tables";
import { NEAR_KM, START_TOLERANCE_MS, alreadyListed, km, likelySame, sameEvent } from "@/lib/events/match";
import { NE_SITE, neList, nePage, pinOf } from "@/lib/events/nagpurevents";
import { PLATFORM_NAMES, offerFromTiers } from "@/lib/events/offers";
import { hostSlugFrom } from "@/lib/slug";
import { badRequest, conflict } from "./errors";

/**
 * Sync Nagpur events from BookMyShow, District, TicketWings and SortMyScene as listing-only listings
 * (Info-only templates: the event page's button opens the source's booking page).
 * Used by /admin/events (Superadmin → Event sync) and `npm run events:sync` (scripts/events/sync.ts).
 *
 * District and TicketWings are fetched over HTTP. BookMyShow and SortMyScene block scripted requests, so they come from
 * exports made by pasting scripts/events/browser-export.js into a browser tab on each site, saved as
 * data/events/bookmyshow.json and data/events/sortmyscene.json (uploading them on the admin page saves them there).
 *
 * nagpurevents.in lists events rather than selling them, so it only fills gaps: facts and the poster (no write-up), linked to
 * the organiser's booking page or Instagram, and folded away as soon as any other source has the event (`alreadyListed`).
 *
 * Rules:
 * - Only events starting between `from` and `to` (IST dates, inclusive) that haven't ended are added or updated.
 * - Rows this owns have ids starting l_imp1_ / s_imp1_ / t_imp1_ / h_imp1_. Nothing else is ever touched.
 * - Upsert by source URL. Existing rows keep their title, summary, description, category, slug and poster (curated by hand);
 *   dates, ticket tiers (prices, sold out), venue, and a missing poster are refreshed from the source.
 * - Duplicates: same start (±30 min, IST) and the same place (within 200 m, or within 2 km when the titles share most words;
 *   with no known venue only the title can match). The copy from the higher-priority source wins
 *   (BookMyShow > District > TicketWings > SortMyScene); within one source an existing row wins over a new one, then one with
 *   a poster, then the smaller URL. When a new copy wins over an existing row, that row is kept (with its curated text) and
 *   pointed at the winning source's URL.
 * - Titles that don't match at all can still be one event: `likelySame` (src/lib/events/match.ts) compares venue, address,
 *   organiser, start, price and occasion, and is used only when the match is one to one. A pair once merged stays merged
 *   (through listing_offers) while its start and place still agree, even if a price changes later.
 * - New rows get a short factual summary built from the fields (type, venue, date, price, platform), never source text.
 * - `prune` removes upcoming events a source no longer lists, only if that source returned events this run and only in the
 *   date range. Being missing from a list proves nothing (District's lists skip events, TicketWings' feed stops at 20), so
 *   for those two the event's own page must say it is gone or cancelled; any error keeps it. Exports can't be checked, so
 *   `prune: "confirmed"` (the nightly run, nobody watching) leaves them alone and also stops at MAX_CONFIRMED per source.
 */

export const EVENT_SOURCES = ["bookmyshow", "district", "ticketwings", "sortmyscene", "nagpurevents"] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];
type Src = EventSource;
const SOURCES = EVENT_SOURCES;
/** Sources that come from a browser export rather than HTTP. */
export const EXPORT_SOURCES = ["bookmyshow", "sortmyscene"] as const;
export type ExportSource = (typeof EXPORT_SOURCES)[number];
export const EXPORT_DIR = "data/events";

export interface SyncOptions {
  from: string;
  to: string;
  dry: boolean;
  /** true: remove what sources no longer list. "confirmed": only what the event's own page confirms (nightly). */
  prune: boolean | "confirmed";
  only?: EventSource[];
  /** Directory with bookmyshow.json / sortmyscene.json (default data/events). */
  dir?: string;
}

export interface SyncReport {
  dry: boolean;
  from: string;
  to: string;
  sources: { source: EventSource; status: "ok" | "skipped" | "failed"; events: number; note: string }[];
  inRange: number;
  duplicates: { kept: { title: string; url: string }; dropped: { title: string; url: string }; reason: string }[];
  added: { title: string; url: string; source: EventSource; start: string; category: string }[];
  updated: { title: string; url: string; changes: string[] }[];
  removed: { title: string; url: string; why: "duplicate" | "no longer listed" | "cancelled" }[];
  notes: string[];
  /** Events found on two or more platforms: the listing links to each, with its price there. */
  multi: { title: string; platforms: string[] }[];
  ms: number;
}

// ---------- constants ----------
const PREFIX = "imp1";
/** More confirmed removals than this for one source in a nightly run looks like the site changing, not organisers cancelling. */
const MAX_CONFIRMED = 5;
const CITY = "c_nagpur";
const CENTER = { lat: 21.1458, lng: 79.0882 };
const PAID_TPL = "tpl_info_paid";
const FREE_TPL = "tpl_info";
const PRIORITY: Record<Src, number> = { bookmyshow: 0, district: 1, ticketwings: 2, sortmyscene: 3, nagpurevents: 4 };
/** Fills gaps only: never leads a listing another source has, and is never shown as a place to buy next to one. */
const FILLER: Src = "nagpurevents";
const PLATFORM: Record<Src, string> = PLATFORM_NAMES;
// next.config.ts images.remotePatterns: other hosts would break next/image.
const IMG_HOSTS = ["cdn.district.in", "assets-in.bmscdn.com", "app.ticketwings.in", "cdn.sortmyscene.com", "assets.nagpurevents.in"];
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

const SUB: Record<string, [string, string | null]> = {
  "art-craft": ["cat_workshops", "cat_workshops_art-craft"], workshops: ["cat_workshops", null],
  comedy: ["cat_events", "cat_events_comedy"], music: ["cat_events", "cat_events_music"], theatre: ["cat_events", "cat_events_theatre"],
  festivals: ["cat_events", "cat_events_festivals"], screenings: ["cat_events", "cat_events_screenings"], "open-mics": ["cat_events", "cat_events_open-mics"],
  talks: ["cat_meetups", "cat_meetups_talks"], startups: ["cat_meetups", "cat_meetups_startups"], running: ["cat_meetups", "cat_meetups_running"],
  wellness: ["cat_workshops", "cat_workshops_wellness"],
};
// First match wins, so the specific kinds come before the broad ones.
const KINDS: [string, RegExp, string][] = [
  ["art-craft", /art & craft|\b(art|craft|painting|candle|pottery)\b.*\bworkshop/, "Art workshop"],
  ["open-mics", /open[ -]?mic/, "Open mic"],
  ["comedy", /comed|stand[ -]?up|roast|laugh/, "Stand-up comedy"],
  ["theatre", /\/plays\/|\bplay\b|theatre|theater|natak|drama|musical/, "Play"],
  ["screenings", /screening|grand prix|formula 1|\bf1\b|watch party|live match/, "Screening"],
  ["running", /marathon|\brun\b|walkathon|cyclothon/, "Run"],
  ["wellness", /yoga|meditation|wellness|sound bath|breathwork|pregnan/, "Wellness session"],
  ["workshops", /\bworkshop\b/, "Workshop"],
  ["startups", /startup|founder|entrepreneur|pitch/, "Startup meetup"],
  ["talks", /\btalks?\b|summit|conference|\bseminars?\b|awards?\b|\btedx?\b/, "Talk"],
  ["festivals", /festival|carnival|\bfest\b|mela|kite/, "Festival"],
  ["music", /concert|music|\blive\b|\bdj\b|night|party|club|bollywood|sufi|ghazal|techno|jam|\bnye\b|band|singer|qawwali|unplugged|gig/, "Live music"],
];

// Not events: day-out attractions (water parks, arcades) and out-of-town trips.
const SKIP = /water ?park|theme park|amusement|\bday out\b|timezone|jus jumpin|trampoline|\btrip\b|\btrek\b/i;

// ---------- helpers ----------
const hash = (s: string, n = 8) => createHash("sha1").update(s).digest("hex").slice(0, n);
const slugify = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const clean = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** Titles in ALL CAPS become Title Case; everything else is left as published. */
const tidyTitle = (s: string) => {
  const t = clean(s);
  return /[a-z]/.test(t) ? t : t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
};
/** Any timestamp → "YYYY-MM-DDTHH:mm:ss+05:30". Strings without a zone are taken as IST. */
function ist(v: string | number | Date): string {
  const d = v instanceof Date ? v : typeof v === "number" ? new Date(v * 1000) : new Date(/([zZ]|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v.length === 16 ? `${v}:00` : v}+05:30`);
  if (Number.isNaN(d.getTime())) throw new Error(`bad date ${v}`);
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 19) + "+05:30";
}
const ms = (s: string) => new Date(s).getTime();
const addMins = (s: string, m: number) => ist(new Date(ms(s) + m * 60000));
async function get(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, headers: { "user-agent": UA, "accept-language": "en-IN", ...(init?.headers ?? {}) } });
  return r.status === 200 ? r.text() : null;
}
function jsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      out.push(...(Array.isArray(j) ? j : [j]));
    } catch {
      // Malformed blocks are skipped.
    }
  }
  return out;
}
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const ageOf = (v: unknown) => {
  const s = clean(v);
  const m = s.match(/(\d{1,2})\s*\+?/);
  return !s || /all/i.test(s) || !m ? "All ages" : `${m[1]}+`;
};

// ---------- normalised event ----------
type Tier = { name: string; price: number; soldOut: boolean };
interface Ev {
  src: Src;
  url: string;
  title: string;
  /** Text used to pick the category: title, source categories, tags. */
  hint: string;
  sessions: { start: string; end: string }[];
  /** True when the source gives no real end time (we guessed it). */
  guessedEnd: boolean;
  venue: string;
  address: string;
  lat: number;
  lng: number;
  img: string | null;
  age: string;
  langs: string[];
  tiers: Tier[];
  org: string;
}

// ---------- sources ----------
const districtEvents = (html: string) =>
  jsonLd(html).filter((d) => String(d["@type"] ?? "").endsWith("Event") || d["@type"] === "Festival") as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
const cancelled = (evs: { eventStatus?: unknown }[]) => evs.length > 0 && evs.every((e) => /Cancell?ed/i.test(String(e.eventStatus ?? "")));

/** What an event's own page says about it. Anything unclear is "unknown", which never removes a listing. */
async function pageState(src: Src, url: string): Promise<"live" | "gone" | "cancelled" | "unknown"> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "en-IN" }, signal: AbortSignal.timeout(20_000) });
    if (r.status === 404 || r.status === 410) return "gone";
    if (r.status !== 200) return "unknown";
    const html = await r.text();
    if (src === "district") {
      const evs = districtEvents(html);
      return cancelled(evs) ? "cancelled" : evs.length ? "live" : "unknown";
    }
    if (src === "ticketwings") {
      // Removed events answer 200 with an empty page whose title has no event name: "Ticketwings || TicketWings".
      const title = html.match(/<title>([^<]*)<\/title>/i)?.[1].trim();
      return !title ? "unknown" : /^ticketwings\s*\|\|\s*ticketwings$/i.test(title) ? "gone" : /\|\|\s*ticketwings$/i.test(title) ? "live" : "unknown";
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** `known`: pages of events already listed here, read even when District's own lists leave them out. */
async function district(known: string[]): Promise<Ev[]> {
  const BASE = "https://www.district.in/events";
  const CATS = ["music", "nightlife", "comedy-shows", "sports-events", "theatre", "fests-fairs", "food-drinks", "screenings", "fitness-events", "conferences",
    "openmics", "workshops", "kids", "art-exhibitions", "activities", "performances", "expos", "social-mixers", "spirituality", "talks", "tours", "festivals",
    "exhibitions", "gaming", "adventure", "concerts", "parties", "standup-comedy", "open-mic", "quizzes", "new-year-parties", "christmas"];
  const links = new Map<string, Set<string>>();
  for (const p of [`${BASE}/upcoming-events-in-nagpur`, ...CATS.map((c) => `${BASE}/${c}-in-nagpur-book-tickets`)]) {
    const html = await get(p);
    if (!html) continue;
    for (const d of jsonLd(html)) {
      if (d["@type"] !== "ItemList") continue;
      for (const { item } of (d.itemListElement as { item?: { url?: string; name?: string; location?: unknown } }[]) ?? []) {
        if (!item?.url || !/nagpur/i.test(JSON.stringify([item.location, item.name]))) continue;
        if (!links.has(item.url)) links.set(item.url, new Set());
        links.get(item.url)!.add(p.split("/events/")[1].replace(/-in-nagpur.*/, ""));
      }
    }
    await sleep(250);
  }
  // No links at all means the lists are down or changed: report nothing rather than only what we already had.
  if (links.size) for (const url of known) if (!links.has(url)) links.set(url, new Set());
  const out: Ev[] = [];
  for (const [url, listedIn] of links) {
    const html = await get(url);
    await sleep(250);
    if (!html) continue;
    const evs = districtEvents(html);
    if (!evs.length || cancelled(evs)) continue;
    const e = evs[0];
    const loc = e.location ?? {};
    const lat = Number(loc.geo?.latitude);
    const lng = Number(loc.geo?.longitude);
    // Multi-date events carry one block per date; the first may span the whole run.
    let occ = evs.map((x) => ({ start: ist(x.startDate), end: ist(x.endDate ?? x.startDate) }));
    if (occ.length > 1 && ms(occ[0].end) >= ms(occ[occ.length - 1].end)) occ = occ.slice(1);
    occ = [...new Map(occ.map((o) => [o.start, o])).values()].sort((a, b) => ms(a.start) - ms(b.start));
    const offers = (e.offers?.offers ?? (e.offers ? [e.offers] : [])) as { name?: string; price?: number; availability?: string }[];
    const vertical = html.match(/event_cover_image_vertical\/[A-Za-z0-9]+\.(?:jpe?g|png|webp)/)?.[0];
    out.push({
      src: "district",
      url,
      title: tidyTitle(e.name),
      hint: `${e.name} ${[...listedIn].join(" ")} ${e.keywords ?? ""}`,
      sessions: occ,
      guessedEnd: !e.endDate,
      venue: clean(loc.name) || "Venue to be announced",
      address: clean(typeof loc.address === "string" ? loc.address : loc.address?.streetAddress) || "Nagpur",
      lat: Number.isFinite(lat) ? lat : CENTER.lat,
      lng: Number.isFinite(lng) ? lng : CENTER.lng,
      img: vertical ? `https://cdn.district.in/assets/events/publisher/${vertical}` : (e.image ?? null),
      age: ageOf(e.typicalAgeRange),
      langs: [e.inLanguage].flat().filter(Boolean).map(String),
      tiers: offers.map((o) => ({ name: clean(o.name) || "Entry", price: Number(o.price) || 0, soldOut: /SoldOut/i.test(String(o.availability)) })),
      org: clean(e.organizer?.name) || clean(loc.name),
    });
  }
  return out;
}

async function ticketwings(): Promise<Ev[]> {
  const body = JSON.stringify({ data: { langType: "1", limit: 1, latestFilterType: "4", deviceId: "0389B882-5535-4361-8153-C2A03674BAD4", deviceType: "3", categoryType: 0, token: "" } });
  const text = await get("https://ticketwings.in/api/new-event", { method: "POST", body, headers: { "content-type": "application/json" } });
  if (!text) return [];
  const list = (JSON.parse(text).latestEvent ?? []) as (Record<string, string> & { locationList?: { latitude?: string; longitude?: string }[] })[];
  const out: Ev[] = [];
  for (const e of list) {
    // The list covers every city; keep events whose first location is within 35 km of Nagpur.
    const loc = Array.isArray(e.locationList) ? e.locationList[0] : undefined;
    const lat = Number(loc?.latitude);
    const lng = Number(loc?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || km({ lat, lng }, CENTER) > 35) continue;
    // startDateTime is right; the per-location timestamp is a day off. 1440 minutes is the API's "no duration" placeholder.
    const start = ist(Number(e.startDateTime));
    const dur = Number(e.durationMinutues);
    const real = dur > 0 && dur < 1440;
    const price = Number(String(e.ticketPrice ?? "").replace(/[^\d.]/g, "")) || 0; // "1,500"
    const venue = clean(e.displayLocation || e.location).split(",")[0];
    out.push({
      src: "ticketwings",
      url: `https://ticketwings.in/event/${e.eventDetailId}/${e.eventSlug}`,
      title: tidyTitle(e.eventName),
      hint: `${e.eventName} ${e.eventCategoryName} ${e.language}`,
      sessions: [{ start, end: addMins(start, real ? dur : 240) }],
      guessedEnd: !real,
      venue,
      address: `${clean(e.displayLocation || e.location)}, Nagpur`,
      lat,
      lng,
      img: e.eventImageUrl || null,
      age: ageOf(e.ageRestrict),
      langs: [],
      tiers: [{ name: e.isFree === "1" || price === 0 ? "Free entry" : "Entry", price: e.isFree === "1" ? 0 : price, soldOut: false }],
      org: venue,
    });
  }
  return out;
}

/**
 * `known`: pins of rows already here by booking link, so map links are only opened for new events. `complete` is true when
 * every event on the site was read, which is what lets a missing one count as taken down.
 */
async function nagpurevents(known: Map<string, { lat: number; lng: number }>): Promise<{ events: Ev[]; complete: boolean; unpriced: string[] }> {
  const home = await get(NE_SITE);
  if (!home) throw new Error("Couldn't load nagpurevents.in");
  const list = neList(home);
  if (!list.slugs.length) throw new Error("No events found on nagpurevents.in's home page");
  let complete = list.complete;
  const events: Ev[] = [];
  const unpriced: string[] = [];
  const used = new Set<string>();
  for (const slug of list.slugs) {
    await sleep(250);
    const html = await get(`${NE_SITE}/events/${slug}`).catch(() => null);
    const p = html ? nePage(slug, html) : null;
    if (!p) {
      complete = false;
      continue;
    }
    if (p.cancelled) continue;
    // No price shown: a listing without one reads as free, so leave it out rather than mislead.
    if (p.price === null) {
      unpriced.push(clean(p.title));
      continue;
    }
    const url = used.has(p.link) ? p.page : p.link; // two events can share one form
    used.add(url);
    let pin = known.get(url) ?? null;
    if (!pin && p.mapLink) {
      const r = await fetch(p.mapLink, { redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch(() => null);
      pin = pinOf(r?.headers.get("location") ?? null);
    }
    if (pin && km(pin, CENTER) > 60) pin = null;
    const start = ist(p.start);
    const venue = clean(p.venue) || "Venue to be announced";
    events.push({
      src: "nagpurevents", url, title: tidyTitle(p.title), hint: p.hint, sessions: [{ start, end: p.end ? ist(p.end) : addMins(start, 240) }], guessedEnd: !p.end,
      venue, address: `${venue}, Nagpur`, lat: pin?.lat ?? CENTER.lat, lng: pin?.lng ?? CENTER.lng, img: p.poster, age: "All ages", langs: [],
      tiers: [{ name: p.price === 0 ? "Free entry" : "Entry", price: p.price, soldOut: p.soldOut }], org: clean(p.org) || venue,
    });
  }
  return { events, complete, unpriced };
}

let exportDir = EXPORT_DIR;
function readExport(name: string): { events: Record<string, any>[] } | null { // eslint-disable-line @typescript-eslint/no-explicit-any
  const f = resolve(/* turbopackIgnore: true */ process.cwd(), exportDir, name);
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, "utf8"));
}

export interface ExportInfo {
  source: ExportSource;
  events: number;
  crawledAt: string | null;
}

/** What's in the saved browser exports, for the admin page. */
export function exportStatus(dir = EXPORT_DIR): Record<ExportSource, ExportInfo | null> {
  const out = {} as Record<ExportSource, ExportInfo | null>;
  for (const s of EXPORT_SOURCES) {
    try {
      const f = resolve(/* turbopackIgnore: true */ process.cwd(), dir, `${s}.json`);
      const j = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
      out[s] = j ? { source: s, events: Array.isArray(j.events) ? j.events.length : 0, crawledAt: typeof j.crawledAt === "string" ? j.crawledAt : null } : null;
    } catch {
      out[s] = null;
    }
  }
  return out;
}

/** Saves an uploaded browser export after checking it is one (right source, an events list). */
export function saveExport(source: ExportSource, data: unknown, dir = EXPORT_DIR): ExportInfo {
  const j = data as { source?: unknown; events?: unknown; crawledAt?: unknown };
  // The older scripts/crawl/bookmyshow.browser.js export says "in.bookmyshow.com" and has the same event shape.
  const named = j && typeof j === "object" ? String(j.source ?? "") : "";
  if (!named.includes(source)) throw badRequest(`That file isn't a ${PLATFORM[source]} export (source: ${named || "missing"})`);
  if (!Array.isArray(j.events)) throw badRequest("That file has no events list");
  const root = resolve(/* turbopackIgnore: true */ process.cwd(), dir);
  mkdirSync(root, { recursive: true });
  writeFileSync(resolve(root, `${source}.json`), JSON.stringify(data) + "\n");
  return { source, events: j.events.length, crawledAt: typeof j.crawledAt === "string" ? j.crawledAt : null };
}

function exportNote(s: Src) {
  const info = (EXPORT_SOURCES as readonly string[]).includes(s) ? exportStatus(exportDir)[s as ExportSource] : null;
  return info?.crawledAt ? `From export made ${info.crawledAt.slice(0, 16).replace("T", " ")} UTC` : "From export";
}

function bookmyshow(): Ev[] | null {
  const data = readExport("bookmyshow.json");
  if (!data) return null;
  const out: Ev[] = [];
  for (const x of data.events) {
    const evs = (x.events ?? []).filter((e: any) => /nagpur/i.test(JSON.stringify(e.loc))); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!evs.length) continue;
    const e = evs[0];
    const lat = Number(e.loc?.lat);
    const lng = Number(e.loc?.lng);
    const sessions = [...new Map(evs.map((v: any) => [ist(v.start), { start: ist(v.start), end: ist(v.end ?? v.start) }])).values()] as Ev["sessions"]; // eslint-disable-line @typescript-eslint/no-explicit-any
    for (const s of sessions) if (ms(s.end) <= ms(s.start)) s.end = addMins(s.start, 120);
    out.push({
      src: "bookmyshow",
      url: x.url,
      title: tidyTitle(e.name),
      hint: `${x.url} ${e.name} ${x.meta?.category ?? ""} ${x.meta?.genre ?? ""} ${x.meta?.tags ?? ""}`,
      sessions: sessions.sort((a, b) => ms(a.start) - ms(b.start)),
      guessedEnd: !e.end,
      venue: clean(e.loc?.name) || "Venue to be announced",
      address: clean(e.loc?.addr) || "Nagpur",
      lat: Number.isFinite(lat) ? lat : CENTER.lat,
      lng: Number.isFinite(lng) ? lng : CENTER.lng,
      img: x.portrait ?? (Array.isArray(e.img) ? e.img[0] : e.img) ?? null,
      age: ageOf(e.age),
      langs: [e.lang].flat().filter(Boolean).flatMap((l: string) => String(l).split(/,\s*/)),
      tiers: (e.offers ?? []).map(([name, price, avail]: [string, number, string]) => ({ name: clean(name) || "Entry", price: Number(price) || 0, soldOut: /SoldOut/i.test(avail ?? "") })),
      org: clean(e.org) || clean(e.performer?.[0]) || clean(e.loc?.name),
    });
  }
  return out;
}

function sortmyscene(): Ev[] | null {
  const data = readExport("sortmyscene.json");
  if (!data) return null;
  const out: Ev[] = [];
  for (const x of data.events) {
    const e = x.ld ?? {};
    // No price shown means we can't say what entry costs; leave it out rather than guess.
    if (x.priceFrom == null) continue;
    const loc = e.location ?? {};
    const lat = Number(loc.geo?.latitude);
    const lng = Number(loc.geo?.longitude);
    const start = ist(e.startDate);
    out.push({
      src: "sortmyscene",
      url: x.url,
      title: tidyTitle(e.name),
      hint: `${e.name} ${e.description ?? ""}`.slice(0, 400),
      sessions: [{ start, end: e.endDate ? ist(e.endDate) : addMins(start, 240) }],
      guessedEnd: !e.endDate,
      venue: clean(loc.name) || "Venue to be announced",
      address: clean(typeof loc.address === "string" ? loc.address : loc.address?.streetAddress) || "Nagpur",
      lat: Number.isFinite(lat) ? lat : CENTER.lat,
      lng: Number.isFinite(lng) ? lng : CENTER.lng,
      img: (Array.isArray(e.image) ? e.image[0] : e.image) ?? null,
      age: ageOf(e.typicalAgeRange),
      langs: [],
      tiers: [{ name: x.priceFrom === 0 ? "Free entry" : "Tickets", price: x.priceFrom, soldOut: !!x.soldOut }],
      org: clean(e.organizer?.name) || clean(loc.name),
    });
  }
  return out;
}

// ---------- summary for new rows ----------
function kindOf(ev: { hint: string; title: string }) {
  const t = `${ev.title} ${ev.hint}`.toLowerCase();
  return KINDS.find(([, re]) => re.test(t)) ?? null;
}
function summaryFor(ev: Ev) {
  const kind = kindOf(ev)?.[2] ?? "Event";
  const s = ev.sessions[0].start;
  const d = new Date(ms(s) + 0);
  const day = d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  const more = ev.sessions.length > 1 ? ` (${ev.sessions.length} dates)` : "";
  const paid = ev.tiers.filter((t) => t.price > 0).map((t) => t.price);
  if (ev.src === FILLER) return `${kind} at ${ev.venue}, ${day} at ${time}${more}. ${paid.length ? `Entry from ₹${Math.min(...paid).toLocaleString("en-IN")}.` : "Free entry."}`;
  const price = paid.length ? `Tickets from ₹${Math.min(...paid).toLocaleString("en-IN")} on ${PLATFORM[ev.src]}.` : `Free entry; get a pass on ${PLATFORM[ev.src]}.`;
  return `${kind} at ${ev.venue}, ${day} at ${time}${more}. ${price}`;
}

// ---------- database ----------
interface Existing {
  listing: Listing;
  sessions: Session[];
  tickets: TicketType[];
}
const srcOf = (l: Listing): Src => (l.tags.find((t) => (SOURCES as readonly string[]).includes(t)) as Src) ?? "sortmyscene";

async function loadExisting(db: Db) {
  const rows = await db.selectFrom("listings").selectAll().where("id", "like", `l_${PREFIX}_%`).execute();
  const ids = rows.map((r) => r.id);
  const ses = await db.selectFrom("listingSessions").selectAll().where("listingId", "in", ids).orderBy("startsAt").execute();
  const tix = await db.selectFrom("ticketTypes").selectAll().where("listingId", "in", ids).orderBy("sort").execute();
  return rows.map(
    (r): Existing => ({
      listing: M.listingFromRow(r),
      sessions: ses.filter((s) => s.listingId === r.id).map(M.sessionFromRow),
      tickets: tix.filter((t) => t.listingId === r.id).map(M.ticketFromRow),
    }),
  );
}

/** Imported rows linked to a listing that sells the event here, with the addresses they came from and their first upcoming date. */
async function loadSoldHere(db: Db) {
  const rows = await db.selectFrom("listingSoldHere").select(["importedId", "urls"]).execute();
  if (!rows.length) return [];
  const listings = await db.selectFrom("listings").selectAll().where("id", "in", rows.map((r) => r.importedId)).execute();
  const ses = await db.selectFrom("listingSessions").select(["listingId", "startsAt", "endsAt"]).where("listingId", "in", rows.map((r) => r.importedId)).orderBy("startsAt").execute();
  const now = Date.now();
  return listings.map((r) => {
    const mine = ses.filter((s) => s.listingId === r.id);
    const first = mine.find((s) => ms(s.endsAt) > now) ?? mine[0];
    let urls: string[] = [];
    try {
      urls = JSON.parse(rows.find((x) => x.importedId === r.id)!.urls) as string[];
    } catch {}
    return { listing: M.listingFromRow(r), urls, start: first?.startsAt ?? null };
  });
}

/** Deletes listings and everything that points at them. Rows with bookings or guide entries are ended instead. */
async function removeListings(db: Db, ids: string[]) {
  if (!ids.length) return { deleted: 0, ended: 0 };
  const booked = new Set([
    ...(await db.selectFrom("bookings").select("listingId").where("listingId", "in", ids).execute()).map((r) => r.listingId!),
    ...(await db.selectFrom("guideItems").select("listingId").where("listingId", "in", ids).execute()).map((r) => r.listingId!),
  ]);
  const del = ids.filter((id) => !booked.has(id));
  const end = ids.filter((id) => booked.has(id));
  if (end.length) await db.updateTable("listings").set({ status: "ended" }).where("id", "in", end).execute();
  if (del.length) {
    await db.deleteFrom("userSaved").where("itemId", "in", del).execute();
    await db.deleteFrom("listingViews").where("targetId", "in", del).execute();
    await db.deleteFrom("listingOffers").where("listingId", "in", del).execute();
    await db.deleteFrom("ticketTypes").where("listingId", "in", del).execute();
    await db.deleteFrom("listingSessions").where("listingId", "in", del).execute();
    await db.deleteFrom("listings").where("id", "in", del).execute();
  }
  return { deleted: del.length, ended: end.length };
}

// ---------- main ----------
interface Cand {
  key: string;
  src: Src;
  url: string;
  title: string;
  start: string;
  lat: number;
  lng: number;
  hasImg: boolean;
  /** False when the venue isn't known (the point is just the city centre), so distance says nothing. */
  geo: boolean;
  venue: string;
  address: string;
  host: string;
  price: number | null;
  kind: string | null;
  /** An existing row whose platform answered this run without it: that platform no longer lists the event. */
  stale: boolean;
  ev?: Ev;
  ex?: Existing;
}

let running = false;

export async function syncEvents(db: Db, opts: SyncOptions): Promise<SyncReport> {
  if (running) throw conflict("A sync is already running. Try again in a minute.");
  running = true;
  try {
    return await run(db, opts);
  } finally {
    running = false;
  }
}

async function run(db: Db, opts: SyncOptions): Promise<SyncReport> {
  const { from, to, dry, prune } = opts;
  const only = opts.only?.length ? opts.only : [...SOURCES];
  exportDir = opts.dir ?? EXPORT_DIR;
  const report: SyncReport = { dry, from, to, sources: [], inRange: 0, duplicates: [], added: [], updated: [], removed: [], notes: [], multi: [], ms: 0 };
  const t0 = Date.now();
  const nowMs = Date.now();
  const inRange = (s: string) => {
    const ymd = s.slice(0, 10); // already IST
    return ymd >= from && ymd <= to;
  };

  // 1. Fetch.
  const knownDistrict = only.includes("district")
    ? (await db
        .selectFrom("listings").innerJoin("listingSessions", "listingSessions.listingId", "listings.id")
        .select("listings.externalUrl").distinct()
        .where("listings.id", "like", `l_${PREFIX}_%`).where("listings.externalUrl", "like", "https://www.district.in/%")
        .where("listingSessions.endsAt", ">", ist(new Date(nowMs)))
        .execute()).map((r) => r.externalUrl!)
    : [];
  const fetched: Partial<Record<Src, Ev[] | null>> = {};
  let fillerComplete = false;
  const read = async (s: Src): Promise<Ev[] | null> => {
    if (s === "district") return district(knownDistrict);
    if (s === "ticketwings") return ticketwings();
    if (s === "bookmyshow") return bookmyshow();
    if (s === "sortmyscene") return sortmyscene();
    const pins = await db.selectFrom("listings").select(["externalUrl", "lat", "lng"]).where("id", "like", `l_${PREFIX}_%`).where("externalUrl", "is not", null).execute();
    const known = new Map<string, { lat: number; lng: number }>();
    for (const p of pins) {
      const pin = { lat: Number(p.lat), lng: Number(p.lng) };
      if (p.lat != null && p.lng != null && km(pin, CENTER) > 0.05) known.set(p.externalUrl!, pin);
    }
    const r = await nagpurevents(known);
    fillerComplete = r.complete;
    if (r.unpriced.length) report.notes.push(`Left out because NagpurEvents shows no price: ${r.unpriced.join("; ")}.`);
    return r.events;
  };
  // Different sites, so they are read side by side; each is still read one page at a time.
  const results = await Promise.allSettled(only.map(read));
  only.forEach((s, i) => {
    const res = results[i];
    const n = res.status === "fulfilled" ? res.value : null;
    fetched[s] = n;
    if (res.status === "rejected") {
      report.sources.push({ source: s, status: "failed", events: 0, note: (res.reason as Error).message });
      return;
    }
    const isExport = (EXPORT_SOURCES as readonly string[]).includes(s);
    report.sources.push(
      n == null
        ? { source: s, status: "skipped", events: 0, note: isExport ? `No export at ${exportDir}/${s}.json` : "Source unavailable" }
        : { source: s, status: "ok", events: n.length, note: isExport ? exportNote(s) : s === FILLER && !fillerComplete ? "Fetched live, but some events couldn't be read" : "Fetched live" },
    );
  });

  // 2. Window: in range, not ended. Sessions outside the range are dropped.
  const incoming: Ev[] = [];
  const seenUrl = new Set<string>();
  for (const s of only)
    for (const ev of fetched[s] ?? []) {
      if (seenUrl.has(ev.url)) continue;
      seenUrl.add(ev.url);
      ev.sessions = ev.sessions.filter((x) => inRange(x.start) && ms(x.end) > nowMs);
      if (SKIP.test(`${ev.title} ${ev.hint}`)) continue;
      if (ev.sessions.length && ev.tiers.length) incoming.push(ev);
    }

  {
    // Events now sold on tonite (Listing moderation → "Sold on tonite"): their imported copy is left alone, and the
    // event is skipped on every platform, by address or by the duplicate rule.
    const soldHere = await loadSoldHere(db);
    const soldIds = new Set(soldHere.map((x) => x.listing.id));
    const soldUrls = new Set(soldHere.flatMap((x) => x.urls));
    const existing = (await loadExisting(db)).filter((x) => !soldIds.has(x.listing.id));
    const skippedHere: string[] = [];
    for (let i = incoming.length - 1; i >= 0; i--) {
      const ev = incoming[i];
      const a = { src: ev.src, title: ev.title, venue: ev.venue, start: ev.sessions[0].start, lat: ev.lat, lng: ev.lng, geo: !/to be announced|\btba\b/i.test(ev.venue) && km(ev, CENTER) > 0.05 };
      const hit =
        soldUrls.has(ev.url) ||
        soldHere.some(({ listing: l, start }) => !!start && l.lat != null && l.lng != null && sameEvent(a, { src: "tonite", title: l.title, venue: l.venueName ?? "", start, lat: l.lat, lng: l.lng, geo: true }).same);
      if (hit) {
        incoming.splice(i, 1);
        skippedHere.push(ev.title);
      }
    }
    {
      // Fill-in events: not the ones hosts list on tonite themselves, nor ones we already have from the platform they link to.
      const own = await db
        .selectFrom("listings").innerJoin("listingSessions", "listingSessions.listingId", "listings.id").innerJoin("hosts", "hosts.id", "listings.hostId")
        .select(["listings.title", "listings.venueName", "listings.address", "listings.lat", "listings.lng", "listings.externalUrl", "hosts.brandName", "listingSessions.startsAt"])
        .where("listings.cityId", "=", CITY).where("listings.status", "=", "live").where("listings.id", "not like", `l_${PREFIX}_%`)
        .where("listingSessions.endsAt", ">", ist(new Date(nowMs))).execute();
      const from = new Map(existing.map((x) => [x.listing.externalUrl, srcOf(x.listing)]));
      for (let i = incoming.length - 1; i >= 0; i--) {
        const ev = incoming[i];
        if (ev.src !== FILLER) continue;
        const a = { src: ev.src, url: ev.url, title: ev.title, venue: ev.venue, address: ev.address, host: ev.org, price: null, kind: null, start: ev.sessions[0].start, lat: ev.lat, lng: ev.lng, geo: km(ev, CENTER) > 0.05 };
        const mine = own.some((o) => alreadyListed(a, { src: "tonite", url: o.externalUrl ?? "", title: o.title, venue: o.venueName ?? "", address: o.address ?? "", host: o.brandName, price: null, kind: null, start: ist(o.startsAt), lat: Number(o.lat ?? 0), lng: Number(o.lng ?? 0), geo: o.lat != null && o.lng != null }));
        if (mine) skippedHere.push(ev.title);
        if (mine || (from.get(ev.url) ?? FILLER) !== FILLER) incoming.splice(i, 1);
      }
    }
    if (skippedHere.length) report.notes.push(`Skipped because they're sold on tonite: ${[...new Set(skippedHere)].join("; ")}.`);
    report.inRange = incoming.length;
    const byUrl = new Map(existing.filter((x) => x.listing.externalUrl).map((x) => [x.listing.externalUrl!, x]));

    // 3. Candidates: every incoming event (joined to its row by URL) plus every existing row the sources didn't return.
    const cands: Cand[] = [];
    const lowest = (t: { price: number }[]) => {
      const paid = t.map((x) => x.price).filter((p) => p > 0);
      return paid.length ? Math.min(...paid) : null;
    };
    const kindTag = (l: Listing) => l.tags.find((t) => t in SUB) ?? null;
    const hostIdsUsed = [...new Set(existing.map((x) => x.listing.hostId))];
    const hostName = new Map(hostIdsUsed.length ? (await db.selectFrom("hosts").select(["id", "brandName"]).where("id", "in", hostIdsUsed).execute()).map((h) => [h.id, h.brandName]) : []);
    const geoOk = (venue: string, p: { lat: number; lng: number }) => !/to be announced|\btba\b/i.test(venue) && km(p, CENTER) > 0.05;
    for (const ev of incoming) {
      const ex = byUrl.get(ev.url);
      cands.push({ key: ev.url, src: ev.src, url: ev.url, title: ex?.listing.title ?? ev.title, start: ev.sessions[0].start, lat: ev.lat, lng: ev.lng, hasImg: !!(ex?.listing.media.length || ev.img), geo: geoOk(ev.venue, ev) && (!ex || (ex.listing.lat != null && ex.listing.lng != null && geoOk(ex.listing.venueName ?? "", { lat: ex.listing.lat, lng: ex.listing.lng }))), venue: ev.venue, address: ev.address, host: ev.org, price: lowest(ev.tiers), kind: (ex && kindTag(ex.listing)) ?? kindOf(ev)?.[0] ?? null, stale: false, ev, ex });
    }
    for (const ex of existing) {
      if (ex.listing.externalUrl && seenUrl.has(ex.listing.externalUrl) && incoming.some((e) => e.url === ex.listing.externalUrl)) continue;
      const first = ex.sessions.find((s) => ms(s.endsAt) > nowMs) ?? ex.sessions[0];
      const { lat, lng } = ex.listing;
      // Imported rows always have a location; anything without one is not ours to dedupe.
      if (!first || lat == null || lng == null) continue;
      cands.push({ key: ex.listing.id, src: srcOf(ex.listing), url: ex.listing.externalUrl ?? ex.listing.id, title: ex.listing.title, start: first.startsAt, lat, lng, hasImg: !!ex.listing.media.length, geo: geoOk(ex.listing.venueName ?? "", { lat, lng }), venue: ex.listing.venueName ?? "", address: ex.listing.address ?? "", host: hostName.get(ex.listing.hostId) ?? "", price: lowest(ex.tickets), kind: kindTag(ex.listing), stale: !!fetched[srcOf(ex.listing)]?.length && inRange(first.startsAt), ex });
    }

    // 4. Duplicates (union-find over pairs).
    const parent = cands.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const why = new Map<string, string>();
    const maybe: [number, number][] = [];
    for (let i = 0; i < cands.length; i++)
      for (let j = i + 1; j < cands.length; j++) {
        const a = cands[i];
        const b = cands[j];
        // The rule (and why a title match is always needed) is in src/lib/events/match.ts.
        // Fill-in events are matched below by a looser rule, except against each other.
        if ((a.src === FILLER) !== (b.src === FILLER)) continue;
        const m = sameEvent(a, b);
        if (m.possible && inRange(a.start) && inRange(b.start)) maybe.push([i, j]);
        if (!m.same) continue;
        const d = m.km;
        const sim = m.sim;
        parent[find(j)] = find(i);
        why.set(`${a.key}|${b.key}`, `same start ${a.start.slice(0, 16)}, ${Math.round(d * 1000)} m apart${sim ? `, titles ${Math.round(sim * 100)}% alike` : ""}`);
      }
    // Pairs merged by an earlier run: the listing's offers remember each platform's address.
    const offerRows = await db.selectFrom("listingOffers").select(["listingId", "source", "url"]).where("listingId", "like", `l_${PREFIX}_%`).execute();
    const rowAt = new Map(cands.flatMap((c, i) => (c.ex ? [[c.ex.listing.id, i] as const] : [])));
    const linkedTo = new Map(offerRows.map((o) => [o.url, o.listingId]));
    cands.forEach((c, i) => {
      const j = c.ev && !c.ex ? rowAt.get(linkedTo.get(c.url) ?? "") : undefined;
      if (j === undefined || find(i) === find(j)) return;
      const o = cands[j];
      if (Math.abs(ms(c.start) - ms(o.start)) > START_TOLERANCE_MS || (c.geo && o.geo && km(c, o) > NEAR_KM)) return;
      parent[find(i)] = find(j);
      why.set(`${c.key}|${o.key}`, "already merged by an earlier sync");
    });
    // Same event under unrelated titles. If a copy could pair with two events on one platform, we can't tell which: leave all apart.
    const likely = maybe.flatMap(([i, j]) => {
      const reasons = likelySame(cands[i], cands[j]);
      return reasons ? [{ i, j, reasons }] : [];
    });
    const partners = (i: number, src: Src) => likely.filter((p) => (p.i === i && cands[p.j].src === src) || (p.j === i && cands[p.i].src === src)).length;
    for (const { i, j, reasons } of likely) {
      if (partners(i, cands[j].src) > 1 || partners(j, cands[i].src) > 1) continue;
      const [gi, gj] = [find(i), find(j)];
      if (gi === gj) continue;
      const srcs = (g: number) => new Set(cands.filter((_, k) => find(k) === g).map((c) => c.src));
      const other = srcs(gj);
      if ([...srcs(gi)].some((s) => other.has(s))) continue;
      parent[gj] = gi;
      why.set(`${cands[i].key}|${cands[j].key}`, `same start ${cands[i].start.slice(0, 16)}, ${reasons.join(", ")}, titles differ`);
    }
    // Each fill-in event joins at most one event, so it can never pull two separate ones together.
    cands.forEach((c, i) => {
      if (c.src !== FILLER) return;
      const j = cands.findIndex((o) => o.src !== FILLER && alreadyListed(c, o));
      if (j < 0) return;
      if (find(i) !== find(j)) parent[find(i)] = find(j);
      why.set(`${cands[j].key}|${c.key}`, "NagpurEvents mentions an event we already have");
    });
    const groups = new Map<number, Cand[]>();
    cands.forEach((c, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), c]));
    // A copy its platform has dropped never leads: a platform that still sells the event takes the listing over.
    const rank = (a: Cand, b: Cand) =>
      Number(a.src === FILLER) - Number(b.src === FILLER) || Number(a.stale) - Number(b.stale) || PRIORITY[a.src] - PRIORITY[b.src] || Number(!a.ex) - Number(!b.ex) || Number(!a.hasImg) - Number(!b.hasImg) || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0);

    const drops: string[] = []; // listing ids removed as duplicates
    const plan: { win: Cand; row?: Existing; merged: Cand[] }[] = [];
    for (const g of groups.values()) {
      g.sort(rank);
      const [win, ...rest] = g;
      // A new winner takes over an existing duplicate's row, so curated text and saves survive.
      const row = win.ex ?? rest.find((c) => c.ex)?.ex;
      for (const c of rest) {
        if (c.ex && c.ex !== row) drops.push(c.ex.listing.id);
      }
      plan.push({ win, row, merged: rest });
    }

    // 5. Prune: rows of a source that returned events, in range, that the source no longer lists.
    //    Events that have started are left alone (platforms close sales then), and so is one another platform, not asked
    //    this run, was also selling.
    const pruned: { row: Existing; why: "no longer listed" | "cancelled" }[] = [];
    if (prune) {
      const found = new Map<Src, typeof pruned>();
      const kept: string[] = [];
      for (const p of plan) {
        if (p.win.ev || !p.row) continue;
        const s = srcOf(p.row.listing);
        if (!fetched[s]?.length) continue;
        if (!inRange(p.win.start) || ms(p.win.start) <= nowMs) continue;
        const id = p.row.listing.id;
        if (offerRows.some((o) => o.listingId === id && o.source !== s && !fetched[o.source as Src]?.length)) continue;
        let state: Awaited<ReturnType<typeof pageState>> = "gone";
        if ((EXPORT_SOURCES as readonly string[]).includes(s)) {
          if (prune === "confirmed") continue;
        } else if (s === FILLER) state = fillerComplete ? "gone" : "unknown";
        else state = p.row.listing.externalUrl ? await pageState(s, p.row.listing.externalUrl) : "unknown";
        if (state === "gone" || state === "cancelled") found.set(s, [...(found.get(s) ?? []), { row: p.row, why: state === "gone" ? "no longer listed" : "cancelled" }]);
        else kept.push(`"${p.row.listing.title}" (${PLATFORM[s]}${state === "live" ? ", page still up" : ", couldn't check its page"})`);
      }
      for (const [s, list] of found) {
        if (prune === "confirmed" && list.length > MAX_CONFIRMED) report.notes.push(`${list.length} ${PLATFORM[s]} events look removed at once, so none were deleted. Check them on Superadmin → Event sync.`);
        else pruned.push(...list);
      }
      if (kept.length) report.notes.push(`Not on sale at the source right now, but not confirmed cancelled, so kept: ${kept.join("; ")}.`);
    }

    // 6. Upserts.
    const areas = await db.selectFrom("areas").selectAll().where("cityId", "=", CITY).execute();
    const areaFor = (lat: number, lng: number) => {
      const best = areas
        .filter((a) => a.id !== "a_nagpur_outskirts")
        .map((a) => ({ a, d: km({ lat, lng }, { lat: Number(a.lat), lng: Number(a.lng) }) }))
        .sort((x, y) => x.d - y.d)[0];
      return best.d > 18 ? "a_nagpur_outskirts" : best.a.id;
    };
    const takenSlugs = new Set((await db.selectFrom("listings").select("slug").where("cityId", "=", CITY).execute()).map((r) => r.slug));
    const hostSlugs = new Set((await db.selectFrom("hosts").select("slug").execute()).map((r) => r.slug));
    const hostIds = new Set((await db.selectFrom("hosts").select("id").where("id", "like", `h_${PREFIX}_%`).execute()).map((r) => r.id));
    const now = ist(new Date());
    const imgOk = (u: string | null) => {
      try {
        return !!u && IMG_HOSTS.includes(new URL(u).hostname);
      } catch {
        return false;
      }
    };
    const tierKey = (t: { price: number; soldOut: boolean }[]) => t.map((x) => `${x.price}:${x.soldOut ? 1 : 0}`).sort().join(",");

    const inserts: { ev: Ev; id: string }[] = [];
    const updates: { ex: Existing; ev: Ev; changes: string[] }[] = [];
    for (const p of plan) {
      const ev = p.win.ev;
      if (!ev) continue;
      // Fill a missing poster from any copy of the event.
      if (!imgOk(ev.img)) ev.img = p.merged.map((c) => c.ev?.img ?? null).find(imgOk) ?? ev.img;
      if (!p.row) {
        inserts.push({ ev, id: `l_${PREFIX}_${hash(ev.url)}` });
        continue;
      }
      const ex = p.row;
      const l = ex.listing;
      const changes: string[] = [];
      if (l.externalUrl !== ev.url || srcOf(l) !== ev.src) changes.push("source");
      const cur = ex.sessions.map((s) => s.startsAt).join(",");
      if (cur !== ev.sessions.map((s) => s.start).join(",")) changes.push("dates");
      const exTiers = ex.tickets.map((t) => ({ price: t.price, soldOut: t.qty > 0 && t.sold >= t.qty }));
      if (tierKey(exTiers) !== tierKey(ev.tiers)) changes.push("tickets");
      if (l.lat == null || l.lng == null || km({ lat: l.lat, lng: l.lng }, ev) > 0.2) changes.push("venue");
      if (!l.media.length && imgOk(ev.img)) changes.push("poster");
      if (changes.length) updates.push({ ex, ev, changes });
    }

    // 6b. Offers: one per platform for every copy of an event, on the listing that survives.
    interface OfferPlan { listingId: string; title: string; fresh: T.ListingOffersTable[]; carried: T.ListingOffersTable[]; gone: Src[] }
    const offerPlans: OfferPlan[] = [];
    const offerRow = (listingId: string, c: Cand, tiers: { price: number; soldOut: boolean }[], checkedAt: string): T.ListingOffersTable => {
      const o = offerFromTiers(tiers);
      return { listingId, source: c.src, url: c.url, priceFrom: o.priceFrom === null ? null : Math.round(o.priceFrom * 100), soldOut: o.soldOut ? 1 : 0, checkedAt };
    };
    for (const p of plan) {
      const listingId = p.row?.listing.id ?? (p.win.ev ? `l_${PREFIX}_${hash(p.win.ev.url)}` : null);
      if (!listingId) continue;
      const members = [p.win, ...p.merged];
      // Members are in rank order, so the first of each platform is its best copy.
      const fresh = new Map<Src, Cand>();
      for (const m of members) if (m.ev && !fresh.has(m.src)) fresh.set(m.src, m);
      const kept = new Map<Src, Cand>();
      for (const m of members) if (!m.ev && m.ex?.listing.externalUrl && !m.stale && !fresh.has(m.src) && !kept.has(m.src)) kept.set(m.src, m);
      // A listings site isn't somewhere to buy; it only counts when it is all we have.
      if (fresh.size + kept.size > 1) for (const m of [fresh, kept]) m.delete(FILLER);
      // Only a platform that answered this run can be said to have dropped the event.
      const gone = inRange(p.win.start) ? SOURCES.filter((s) => fetched[s]?.length && !fresh.has(s)) : [];
      offerPlans.push({
        listingId,
        title: p.win.title,
        fresh: [...fresh.values()].map((m) => offerRow(listingId, m, m.ev!.tiers, now)),
        // What we knew about a platform that wasn't asked this run: kept, never overwriting a fresher row.
        carried: [...kept.values()].map((m) => offerRow(listingId, m, m.ex!.tickets.map((t) => ({ price: t.price, soldOut: t.qty > 0 && t.sold >= t.qty })), m.ex!.listing.createdAt)),
        gone,
      });
      const on = [...new Set([...fresh.keys(), ...kept.keys()])];
      if (on.length > 1) report.multi.push({ title: p.win.title, platforms: on.sort((a, b) => PRIORITY[a] - PRIORITY[b]).map((s) => PLATFORM[s]) });
    }
    if (report.multi.length) report.notes.push(`${report.multi.length} ${report.multi.length === 1 ? "event is" : "events are"} on two or more platforms; each listing links to all of them with prices.`);
    const unsure = maybe.filter(([i, j]) => find(i) !== find(j)).map(([i, j]) => `"${cands[i].title}" (${PLATFORM[cands[i].src]}) and "${cands[j].title}" (${PLATFORM[cands[j].src]})`);
    if (unsure.length) report.notes.push(`Same place and time but different titles, so kept as separate listings (check they really are different events): ${unsure.join("; ")}.`);

    // 7. Report.
    const titleOf = (c: Cand) => c.title;
    for (const p of plan)
      for (const c of p.merged) {
        const reason = why.get(`${p.win.key}|${c.key}`) ?? why.get(`${c.key}|${p.win.key}`) ?? "same event (via another copy)";
        const tie =
          p.win.src === c.src
            ? `same source; ${p.win.ex && !c.ex ? "already listed" : p.win.hasImg && !c.hasImg ? "has a poster" : "smaller URL"}`
            : `${PLATFORM[p.win.src]} ranks above ${PLATFORM[c.src]}`;
        report.duplicates.push({ kept: { title: titleOf(p.win), url: p.win.url }, dropped: { title: titleOf(c), url: c.url }, reason: `${reason}; ${tie}` });
      }
    report.added = inserts.map(({ ev }) => ({ title: ev.title, url: ev.url, source: ev.src, start: ev.sessions[0].start, category: kindOf(ev)?.[0] ?? "events" }));
    report.updated = updates.map((u) => ({ title: u.ex.listing.title, url: u.ev.url, changes: u.changes }));
    const exById = new Map(existing.map((x) => [x.listing.id, x]));
    report.removed = [
      ...drops.map((id) => ({ title: exById.get(id)!.listing.title, url: exById.get(id)!.listing.externalUrl ?? "", why: "duplicate" as const })),
      ...pruned.map((x) => ({ title: x.row.listing.title, url: x.row.listing.externalUrl ?? "", why: x.why })),
    ];
    report.ms = Date.now() - t0;
    if (dry) return report;

    // 8. Write.
    await db.transaction().execute(async (trx) => {
      if (inserts.some((x) => x.ev.tiers.some((t) => t.price > 0)) && !(await trx.selectFrom("journeyTemplates").select("id").where("id", "=", PAID_TPL).executeTakeFirst())) {
        const base = await trx.selectFrom("journeyTemplates").selectAll().where("id", "=", FREE_TPL).executeTakeFirstOrThrow();
        const maxSort = await trx.selectFrom("journeyTemplates").select((eb) => eb.fn.max("sort").as("m")).executeTakeFirst();
        await trx
          .insertInto("journeyTemplates")
          .values({
            ...base, id: PAID_TPL, name: "Info only (paid)", pricing: "paid", sort: Number(maxSort?.m ?? 0) + 1,
            description: "Listing only, no booking on this app. Shows ticket prices; the button opens the organiser's ticketing page.",
            allowedCategories: JSON.stringify(["events", "exhibitions", "meetups", "workshops", "activities"]),
          })
          .execute();
      }
      const tierRows = (lid: string, h: string, tiers: Tier[]) =>
        tiers.map((t, i) => M.ticketToRow({ id: `t_${PREFIX}_${h}_${i + 1}`, listingId: lid, sessionId: null, name: t.name, description: "", price: t.price, qty: 200, sold: t.soldOut ? 200 : 0, perOrderMax: 10, isPass: false, ...STANDARD_TICKET }, i));
      const sessionRows = (lid: string, h: string, sessions: Ev["sessions"]) =>
        sessions.map((s, i) => M.sessionToRow({ id: `s_${PREFIX}_${h}_${i + 1}`, listingId: lid, startsAt: s.start, endsAt: s.end, capacity: 500, label: "Show", sold: 0 } as Session & { sold: number }));
      const hostFor = async (org: string) => {
        const id = `h_${PREFIX}_${slugify(org).slice(0, 40)}`;
        if (hostIds.has(id)) return id;
        let slug = hostSlugFrom(org);
        for (let i = 2; hostSlugs.has(slug); i++) slug = `${hostSlugFrom(org).slice(0, 36)}-${i}`;
        hostSlugs.add(slug);
        hostIds.add(id);
        await trx
          .insertInto("hosts")
          .values(
            M.hostToRow({
              id, userId: null, type: "organiser", brandName: org, cityId: CITY, bio: `${org} hosts events in Nagpur.`, instagram: null, kycStatus: "none",
              status: "approved", since: now.slice(0, 10), contactName: org, contactPhone: "", email: null, website: null, gstin: null, expectedPerMonth: "1–2",
              wantsPaid: false, documents: [], reviewNote: null, submittedAt: now, slug, settings: null, mode: "marketplace",
            } as never),
          )
          .execute();
        return id;
      };

      for (const { ev, id } of inserts) {
        const h = id.slice(`l_${PREFIX}_`.length);
        const kind = kindOf(ev)?.[0];
        const [categoryId, subcategoryId] = kind ? SUB[kind] : ["cat_events", null];
        let slug = `${slugify(ev.title).slice(0, 70)}-${h.slice(0, 4)}`;
        for (let i = 2; takenSlugs.has(slug); i++) slug = `${slugify(ev.title).slice(0, 66)}-${h.slice(0, 4)}-${i}`;
        takenSlugs.add(slug);
        const summary = summaryFor(ev);
        await trx
          .insertInto("listings")
          .values(
            M.listingToRow({
              id, hostId: await hostFor(ev.org || ev.venue), cityId: CITY, areaId: areaFor(ev.lat, ev.lng), categoryId, subcategoryId,
              templateId: ev.tiers.some((t) => t.price > 0) ? PAID_TPL : FREE_TPL, slug, title: ev.title, summary, description: summary,
              media: imgOk(ev.img) ? [ev.img!] : [], venueName: ev.venue, address: ev.address, lat: ev.lat, lng: ev.lng, ageLimit: ev.age, languages: ev.langs,
              tags: [kind ?? "events", ev.src], thingsToKnow: [], externalUrl: ev.url, status: "live", featuredRank: null, formFields: [], createdAt: now, reviewNote: null,
              visibility: "public", shareToken: null, inviteOnly: false,
            } as Listing),
          )
          .execute();
        await trx.insertInto("listingSessions").values(sessionRows(id, h, ev.sessions)).execute();
        await trx.insertInto("ticketTypes").values(tierRows(id, h, ev.tiers)).execute();
      }

      for (const { ex, ev, changes } of updates) {
        const l = ex.listing;
        const h = l.id.slice(`l_${PREFIX}_`.length);
        const patch: Partial<Listing> = {};
        if (changes.includes("source")) patch.externalUrl = ev.url;
        if (changes.includes("source")) patch.tags = [...l.tags.filter((t) => !(SOURCES as readonly string[]).includes(t)), ev.src];
        if (changes.includes("venue")) Object.assign(patch, { venueName: ev.venue, address: ev.address, lat: ev.lat, lng: ev.lng, areaId: areaFor(ev.lat, ev.lng) });
        if (changes.includes("poster")) patch.media = [ev.img!];
        if (changes.includes("tickets")) patch.templateId = ev.tiers.some((t) => t.price > 0) ? PAID_TPL : FREE_TPL;
        if (Object.keys(patch).length) await trx.updateTable("listings").set(M.listingPatch(patch)).where("id", "=", l.id).execute();
        if (changes.includes("dates")) {
          // Keep the curated end time's length when the source doesn't give a real end.
          const len = ex.sessions[0] ? ms(ex.sessions[0].endsAt) - ms(ex.sessions[0].startsAt) : 0;
          const sessions = ev.guessedEnd && len > 0 ? ev.sessions.map((s) => ({ start: s.start, end: ist(new Date(ms(s.start) + len)) })) : ev.sessions;
          await trx.deleteFrom("listingSessions").where("listingId", "=", l.id).execute();
          await trx.insertInto("listingSessions").values(sessionRows(l.id, h, sessions)).execute();
        }
        if (changes.includes("tickets")) {
          await trx.deleteFrom("ticketTypes").where("listingId", "=", l.id).execute();
          await trx.insertInto("ticketTypes").values(tierRows(l.id, h, ev.tiers)).execute();
        }
      }

      for (const o of offerPlans) {
        const replace = [...new Set([...o.gone, ...o.fresh.map((x) => x.source)])];
        if (replace.length) await trx.deleteFrom("listingOffers").where("listingId", "=", o.listingId).where("source", "in", replace).execute();
        if (o.fresh.length) await trx.insertInto("listingOffers").values(o.fresh).execute();
        for (const c of o.carried) {
          const has = await trx.selectFrom("listingOffers").select("source").where("listingId", "=", o.listingId).where("source", "=", c.source).executeTakeFirst();
          if (!has) await trx.insertInto("listingOffers").values(c).execute();
        }
      }

      const r = await removeListings(trx, [...new Set([...drops, ...pruned.map((x) => x.row.listing.id)])]);
      if (r.ended) report.notes.push(`${r.ended} removed rows had bookings or guide entries, so they were marked ended instead.`);
    });
    report.ms = Date.now() - t0;
    return report;
  }
}

/** Imported listings per source: all of them, and those with a date still to come. */
export async function importedCounts(db: Db, now = new Date()) {
  const rows = await db.selectFrom("listings").select(["id", "tags"]).where("id", "like", `l_${PREFIX}_%`).where("status", "=", "live").execute();
  const nowIso = ist(now);
  const upcoming = new Set(
    (await db.selectFrom("listingSessions").select("listingId").where("listingId", "like", `l_${PREFIX}_%`).where("endsAt", ">", nowIso).execute()).map((r) => r.listingId),
  );
  const out = Object.fromEntries(SOURCES.map((s) => [s, { total: 0, upcoming: 0 }])) as Record<EventSource, { total: number; upcoming: number }>;
  for (const r of rows) {
    const tags: string[] = typeof r.tags === "string" ? JSON.parse(r.tags) : ((r.tags as string[] | null) ?? []);
    const s = (tags.find((t) => (SOURCES as readonly string[]).includes(t)) as Src) ?? "sortmyscene";
    out[s].total++;
    if (upcoming.has(r.id)) out[s].upcoming++;
  }
  return out;
}
