import { RatingSummaryInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { adminPutRatingSource } from "@/services/reviews-admin";

/** Set what one source says about one entity (replaces that source's row). */
export const PUT = route(async (req) => {
  await requireAdmin();
  return { summary: await adminPutRatingSource(await body(req, RatingSummaryInputSchema)) };
});
