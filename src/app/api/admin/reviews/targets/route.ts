import { ReviewTargetKindSchema } from "@/contracts";
import { requireAdmin, route } from "@/lib/api/handler";
import { searchReviewTargets } from "@/services/reviews-admin";

/** Target picker. GET ?q=<text>&kind=<venue|listing|host|place> */
export const GET = route(async (req) => {
  await requireAdmin();
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
  const kind = ReviewTargetKindSchema.safeParse(req.nextUrl.searchParams.get("kind"));
  return { targets: await searchReviewTargets(q, kind.success ? kind.data : undefined) };
});
