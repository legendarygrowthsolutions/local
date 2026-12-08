import { ReviewBulkSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { adminBulkReviews } from "@/services/reviews-admin";

/** Publish, unpublish or delete reviews. */
export const POST = route(async (req) => {
  await requireAdmin();
  return { changed: await adminBulkReviews(await body(req, ReviewBulkSchema)) };
});
