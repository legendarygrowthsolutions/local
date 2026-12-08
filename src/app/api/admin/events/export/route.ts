import { z } from "zod";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { EXPORT_SOURCES, saveExport } from "@/services/events-sync";

/** A BookMyShow export with descriptions runs to a few MB. */
const MAX_BYTES = 20 * 1024 * 1024;

export const POST = route(async (req) => {
  await requireAdmin();
  const { source, data } = await body(req, z.object({ source: z.enum(EXPORT_SOURCES), data: z.unknown() }), MAX_BYTES);
  return { export: saveExport(source, data) };
});
