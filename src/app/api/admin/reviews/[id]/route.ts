import { ReviewAdminPatchSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { adminEditReview } from "@/services/reviews-admin";

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  await requireAdmin();
  return { review: await adminEditReview((await params).id, await body(req, ReviewAdminPatchSchema)) };
});
