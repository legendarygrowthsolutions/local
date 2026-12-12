import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { handover } from "@/services/festival/handover";

export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return handover(ctx, req.nextUrl.searchParams.get("day"));
});
