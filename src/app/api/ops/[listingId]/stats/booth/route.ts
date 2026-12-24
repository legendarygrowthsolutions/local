import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { boothStats } from "@/services/festival/booth-stats";

/** GET ?boothId=&day=YYYY-MM-DD → `{ stats, money }`: one counter's own figures, for whoever works it. */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  const q = req.nextUrl.searchParams;
  return boothStats(ctx, { boothId: q.get("boothId"), day: q.get("day") });
});
