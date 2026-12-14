import { z } from "zod";
import { BroadcastAudienceSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { previewAudience } from "@/services/broadcasts";

/** POST /api/admin/broadcasts/preview — how many inboxes this audience reaches. */
export const POST = route(async (req) => {
  const admin = await requireAdmin();
  const { audience, kind } = await body(req, z.object({ audience: BroadcastAudienceSchema, kind: z.enum(["update", "promo"]) }));
  return previewAudience(admin, audience, kind);
});
