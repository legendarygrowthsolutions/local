import { GuideInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { saveGuide } from "@/services/guides";

/** Cover and place photos can arrive as data URLs. */
const MAX_BYTES = 8 * 1024 * 1024;

export const POST = route(async (req) => {
  const u = await requireAdmin();
  return { guide: await saveGuide(u, await body(req, GuideInputSchema, MAX_BYTES)) };
});
