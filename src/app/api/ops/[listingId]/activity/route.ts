import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { recentActivity } from "@/services/festival/handover";

export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  const q = req.nextUrl.searchParams;
  return recentActivity(ctx, { boothId: q.get("boothId"), limit: Number(q.get("limit")) || undefined });
});
