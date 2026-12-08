import { ReviewAdminInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { adminCreateReview } from "@/services/reviews-admin";

/** Add a review by hand (e.g. one from another site, with its link). */
export const POST = route(async (req) => {
  const admin = await requireAdmin();
  return { review: await adminCreateReview(admin, await body(req, ReviewAdminInputSchema)) };
});
