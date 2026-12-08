import type { NextRequest } from "next/server";
import { feedItems, parseFeedQuery, preflight, publicFeed } from "./feed";

/**
 * GET /api/public/events?city=nagpur&from=YYYY-MM-DD&to=YYYY-MM-DD&category=events&sub=comedy&limit=50&page=1
 * Public, read-only, CORS-enabled list of upcoming events (one item per event, with its dates in range).
 */
export const dynamic = "force-dynamic";

export const GET = publicFeed(async (req: NextRequest) => {
  const now = new Date();
  const q = await parseFeedQuery(req.nextUrl.searchParams, now);
  const all = await feedItems(q, now);
  const start = (q.page - 1) * q.limit;
  const items = all.slice(start, start + q.limit);
  const hasMore = start + q.limit < all.length;
  let next: string | null = null;
  if (hasMore) {
    const u = new URL(req.nextUrl.pathname, process.env.NEXT_PUBLIC_SITE_URL ?? req.nextUrl.origin);
    req.nextUrl.searchParams.forEach((v, k) => u.searchParams.set(k, v));
    u.searchParams.set("page", String(q.page + 1));
    next = u.toString();
  }
  return Response.json(
    {
      items,
      page: q.page,
      limit: q.limit,
      total: all.length,
      hasMore,
      next,
      query: { cities: q.cities.map((c) => c.slug), from: q.from, to: q.to, category: q.category ?? null, sub: q.sub ?? null },
      timezone: "Asia/Kolkata",
      currency: "INR",
      generatedAt: now.toISOString(),
    },
    { headers: { "cache-control": "public, max-age=300" } },
  );
});

export const OPTIONS = preflight;
