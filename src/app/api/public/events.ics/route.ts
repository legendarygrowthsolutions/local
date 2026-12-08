import type { NextRequest } from "next/server";
import { SITE_NAME, SITE_URL } from "@/lib/utils";
import { feedItems, parseFeedQuery, preflight, publicFeed } from "../events/feed";
import { toICalendar } from "./ical";

/**
 * GET /api/public/events.ics?city=nagpur&from=…&to=…&category=… : the public events feed as an iCalendar
 * file (one VEVENT per date), for calendar apps. Same filters as /api/public/events; no pagination.
 */
export const dynamic = "force-dynamic";

const MAX_EVENTS = 500;

export const GET = publicFeed(async (req: NextRequest) => {
  const now = new Date();
  const q = await parseFeedQuery(req.nextUrl.searchParams, now);
  const items = await feedItems(q, now);
  const name = `${SITE_NAME} events${q.cities.length === 1 ? ` in ${q.cities[0].name}` : ""}`;
  const body = toICalendar(items, { name, domain: new URL(SITE_URL).hostname, now, max: MAX_EVENTS });
  return new Response(req.method === "HEAD" ? null : body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="events${q.cities.length === 1 ? `-${q.cities[0].slug}` : ""}.ics"`,
      "cache-control": "public, max-age=900",
    },
  });
});

export const HEAD = GET;
export const OPTIONS = preflight;
