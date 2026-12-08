import { z } from "zod";
import { rootDb } from "@/db/client";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { EVENT_SOURCES, exportStatus, syncEvents } from "@/services/events-sync";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const SyncInput = z
  .object({ from: ymd, to: ymd, dry: z.boolean(), prune: z.boolean().default(false), only: z.array(z.enum(EVENT_SOURCES)).min(1, "Pick at least one source") })
  .refine((v) => v.from <= v.to, { message: "The end date is before the start date", path: ["to"] });

/** Fetching District and TicketWings takes ~30 s. */
export const maxDuration = 300;

export const GET = route(async () => {
  await requireAdmin();
  return { exports: exportStatus() };
});

export const POST = route(async (req) => {
  await requireAdmin();
  return { report: await syncEvents(rootDb(), await body(req, SyncInput)) };
});
