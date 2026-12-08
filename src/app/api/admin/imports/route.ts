import { after } from "next/server";
import { z } from "zod";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { executeImportRun, IMPORT_SOURCES, listImportRuns, startImportRun } from "@/services/importers/runs";

const StartInput = z.object({ source: z.enum(IMPORT_SOURCES), cityId: z.string().min(1) });

export const GET = route(async () => {
  await requireAdmin();
  return { runs: await listImportRuns({ limit: 50 }) };
});

/**
 * Start a fetch. Answers as soon as the run row exists; the fetch itself (a few minutes) runs in
 * `after()` on the Node server, writing progress to the row, so the admin can close the tab.
 */
export const POST = route(async (req) => {
  const admin = await requireAdmin();
  const input = await body(req, StartInput);
  const run = await startImportRun({ source: input.source, cityId: input.cityId, user: admin });
  after(() => executeImportRun(run.id));
  return { run };
});
