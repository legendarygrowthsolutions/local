import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { boothBills } from "@/services/festival/bills";

/** A stall's bills with totals: `?boothId=&day=&q=&status=&page=`. */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  const q = req.nextUrl.searchParams;
  return boothBills(ctx, { boothId: q.get("boothId"), day: q.get("day"), q: q.get("q"), status: q.get("status"), page: Number(q.get("page")) || undefined });
});
