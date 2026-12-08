import { requireAdmin, route } from "@/lib/api/handler";
import { getImportRun } from "@/services/importers/runs";

/** One run without its snapshot (the page polls this for progress). */
export const GET = route<{ runId: string }>(async (_req, { params }) => {
  await requireAdmin();
  return { run: await getImportRun((await params).runId) };
});
