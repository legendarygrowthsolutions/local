import type { NextRequest } from "next/server";
import { rootDb } from "@/db/client";
import { route } from "@/lib/api/handler";
import { safeEqual } from "@/lib/crypto";
import { addDays, todayIST } from "@/lib/time";
import { ServiceError } from "@/services/errors";
import { syncEvents } from "@/services/events-sync";

/**
 * `POST /api/cron/events-sync`: the nightly event sync (District, TicketWings, NagpurEvents, and BookMyShow / SortMyScene when their
 * exports are on disk) for today through 60 days ahead, IST. Called by deploy/events-sync-cron.sh (staging) and
 * deploy/prod/events-sync-cron.sh (tonite.in) from cron on the server, with `Authorization: Bearer <CRON_SECRET>`.
 * Merges duplicates, and removes events whose own page says they are gone or cancelled (`prune: "confirmed"`). Every
 * removal is in the response, which the cron script logs.
 */
export const maxDuration = 600;

export const POST = route(async (req: NextRequest) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) throw new ServiceError(503, "cron_disabled", "CRON_SECRET isn't set");
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!safeEqual(given, secret)) throw new ServiceError(401, "unauthorized", "Wrong or missing cron secret");
  const from = todayIST();
  const to = addDays(from, 60);
  const r = await syncEvents(rootDb(), { from, to, dry: false, prune: "confirmed" });
  const bySource = r.sources.map((s) => (s.status === "ok" ? `${s.source} ${s.events}` : `${s.source} ${s.status}`)).join(", ");
  return {
    summary: `${from}..${to}: ${r.added.length} new, ${r.updated.length} updated, ${r.removed.length} removed (${bySource}) in ${r.ms} ms`,
    sources: r.sources,
    added: r.added.map((a) => a.title),
    removed: r.removed,
    merged: r.duplicates.map((d) => `"${d.dropped.title}" into "${d.kept.title}": ${d.reason}`),
    notes: r.notes,
  };
});
