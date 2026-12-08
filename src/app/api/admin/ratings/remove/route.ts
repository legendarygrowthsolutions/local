import { RatingSummaryKeySchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { adminRemoveRatingSource } from "@/services/reviews-admin";

export const POST = route(async (req) => {
  await requireAdmin();
  const k = await body(req, RatingSummaryKeySchema);
  await adminRemoveRatingSource(k.targetKind, k.targetId, k.source);
  return { ok: true };
});
