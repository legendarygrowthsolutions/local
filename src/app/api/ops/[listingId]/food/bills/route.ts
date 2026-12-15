import { OpsFoodBillSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { createFoodBill, foodBills } from "@/services/festival/counter";

/** A billing counter's bills, or the orders sent to a food stall: `?boothId=&day=&q=&status=&page=`. */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  const q = req.nextUrl.searchParams;
  return foodBills(ctx, { boothId: q.get("boothId"), day: q.get("day"), q: q.get("q"), status: q.get("status"), page: Number(q.get("page")) || undefined });
});

/** Take an order at the billing counter and the money for it. */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return createFoodBill(ctx, await body(req, OpsFoodBillSchema));
});
