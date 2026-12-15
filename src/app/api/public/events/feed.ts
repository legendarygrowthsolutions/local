import "server-only";
import type { NextRequest } from "next/server";
import type { City } from "@/contracts";
import { repo } from "@/repositories";
import { getCities, getCity } from "@/services/catalog";
import { allCards } from "@/services/discover";
import { loadInventory } from "@/services/inventory";
import { rateLimit } from "@/services/rate-limit";
import { badRequest, notFound, ServiceError } from "@/services/errors";
import { clientIp } from "@/lib/api/handler";
import { addDays, daysBetween, fromISO, todayIST } from "@/lib/time";
import { absUrl, imageUrl } from "@/lib/markdown/format";
import { markdownHref } from "@/lib/markdown/routes";
import { urlId } from "@/lib/url-id";

/**
 * The public, read-only events feed behind /api/public/events (JSON) and /api/public/events.ics.
 * Only what discovery shows: live listings of approved hosts in active cities, with upcoming dates
 * (allCards applies the same rules as isPublic in services/visibility.ts).
 */

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;
export const DEFAULT_DAYS = 30;
export const MAX_DAYS = 92;
const MAX_SESSIONS_PER_ITEM = 20;
/** Requests per client IP per minute (DB-backed fixed window, shared across instances). */
const RATE_MAX = 120;

export interface FeedQuery {
  cities: City[];
  from: string;
  to: string;
  category?: string;
  sub?: string;
  limit: number;
  page: number;
}

export interface FeedSession {
  id: string;
  start: string;
  end: string;
  label: string;
  soldOut: boolean;
}

export interface FeedItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  markdownUrl: string;
  bookingUrl: string | null;
  /** First date in the requested range. ISO 8601 with +05:30. */
  start: string;
  end: string;
  sessions: FeedSession[];
  sessionCount: number;
  city: { slug: string; name: string };
  /** Null when the organiser hasn't shared a venue yet. */
  venue: { name: string | null; address: string | null; lat: number | null; lng: number | null };
  area: { slug: string; name: string };
  category: { slug: string; label: string; sub: string | null };
  price: { from: number | null; currency: "INR"; free: boolean; label: string };
  image: string | null;
  host: { name: string; url: string };
  soldOut: boolean;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9-]{1,64}$/;

function validDate(s: string) {
  if (!YMD.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function intParam(sp: URLSearchParams, key: string, def: number, min: number, max: number) {
  const raw = sp.get(key);
  if (raw === null || raw === "") return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) throw badRequest(`\`${key}\` must be an integer ≥ ${min}`, "invalid_param");
  return Math.min(n, max);
}

export async function parseFeedQuery(sp: URLSearchParams, now = new Date(), { maxLimit = MAX_LIMIT } = {}): Promise<FeedQuery> {
  const citySlug = sp.get("city")?.trim().toLowerCase();
  let cities: City[];
  if (citySlug) {
    if (!SLUG.test(citySlug)) throw badRequest("Unknown city", "invalid_param");
    const c = await getCity(citySlug);
    if (!c) throw notFound(`No live city "${citySlug}"`);
    cities = [c];
  } else cities = (await getCities()).filter((c) => c.active);

  const today = todayIST(now);
  const from = sp.get("from") || today;
  if (!validDate(from)) throw badRequest("`from` must be a date (YYYY-MM-DD)", "invalid_param");
  const to = sp.get("to") || addDays(from, DEFAULT_DAYS);
  if (!validDate(to)) throw badRequest("`to` must be a date (YYYY-MM-DD)", "invalid_param");
  if (to < from) throw badRequest("`to` must be on or after `from`", "invalid_param");
  if (daysBetween(from, to) > MAX_DAYS) throw badRequest(`The date range can span at most ${MAX_DAYS} days`, "invalid_param");

  const category = sp.get("category")?.trim().toLowerCase() || undefined;
  const sub = sp.get("sub")?.trim().toLowerCase() || undefined;
  if ((category && !SLUG.test(category)) || (sub && !SLUG.test(sub))) throw badRequest("Unknown category", "invalid_param");

  return {
    cities,
    from,
    to,
    category,
    sub,
    limit: intParam(sp, "limit", Math.min(DEFAULT_LIMIT, maxLimit), 1, maxLimit),
    page: intParam(sp, "page", 1, 1, 10_000),
  };
}

/** Every matching event (unpaginated), soonest first. */
export async function feedItems(q: FeedQuery, now = new Date()): Promise<FeedItem[]> {
  const hosts = new Map((await repo.hosts.list()).map((h) => [h.id, h]));
  const out: FeedItem[] = [];
  for (const city of q.cities) {
    const { entries } = await allCards(city, now);
    const picked = entries.filter(
      (e) =>
        e.card.kind === "event" &&
        (!q.category || e.card.categorySlug === q.category) &&
        (!q.sub || e.subSlugs.includes(q.sub)) &&
        e.dates !== "always" &&
        [...e.dates].some((d) => d >= q.from && d <= q.to),
    );
    if (!picked.length) continue;
    const ids = new Set(picked.map((e) => e.card.id));
    const listings = (await repo.listings.listLive(city.id)).filter((l) => ids.has(l.id));
    const byId = new Map(listings.map((l) => [l.id, l]));
    const [inv, templates] = await Promise.all([loadInventory(listings, now), repo.templates.list()]);

    for (const e of picked) {
      const l = byId.get(e.card.id);
      const i = l && inv.get(l.id);
      const host = l && hosts.get(l.hostId);
      if (!l || !i || !host) continue;
      const inRange = i.upcoming.filter((s) => {
        const ymd = fromISO(s.startsAt).ymd;
        return ymd >= q.from && ymd <= q.to;
      });
      if (!inRange.length) continue;
      const bookable = templates.find((t) => t.id === l.templateId)?.bookingMode !== "none";
      const soldOut = e.card.urgency === "Sold out";
      out.push({
        id: l.id,
        title: l.title,
        summary: l.summary,
        url: absUrl(e.card.href),
        markdownUrl: absUrl(markdownHref(e.card.href)),
        bookingUrl: bookable ? absUrl(`/book/e/${urlId(l.id)}`) : l.externalUrl,
        start: inRange[0].startsAt,
        end: inRange[0].endsAt,
        sessions: inRange.slice(0, MAX_SESSIONS_PER_ITEM).map((s) => ({
          id: s.id,
          start: s.startsAt,
          end: s.endsAt,
          label: s.label,
          soldOut: bookable && s.remaining === 0,
        })),
        sessionCount: inRange.length,
        city: { slug: city.slug, name: city.name },
        venue: { name: l.venueName, address: l.address, lat: l.lat, lng: l.lng },
        area: { slug: e.areaSlug, name: e.card.areaName },
        category: { slug: e.card.categorySlug, label: e.card.categoryLabel, sub: e.card.subcategoryLabel },
        price: { from: e.card.priceFrom, currency: "INR", free: e.card.priceFrom === null, label: e.card.priceLabel },
        image: imageUrl(l.media[0]),
        host: { name: host.brandName, url: absUrl(`/b/${host.slug}`) },
        soldOut,
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "Accept, Content-Type",
  "access-control-max-age": "86400",
};

export function preflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** Wraps a public feed handler: per-IP rate limit, CORS on every response, JSON errors. */
export function publicFeed(fn: (req: NextRequest) => Promise<Response>) {
  return async (req: NextRequest) => {
    try {
      await rateLimit(`public-feed:${clientIp(req)}`, RATE_MAX, 60_000, "Too many requests. Slow down and try again in a minute.");
      const res = await fn(req);
      for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
      return res;
    } catch (e) {
      const headers: Record<string, string> = { ...CORS_HEADERS, "cache-control": "no-store" };
      if (e instanceof ServiceError) {
        if (e.status === 429 && typeof e.extra?.retryAfter === "number") headers["retry-after"] = String(e.extra.retryAfter);
        return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status, headers });
      }
      console.error(e);
      return Response.json({ error: { code: "internal", message: "Something went wrong" } }, { status: 500, headers });
    }
  };
}
