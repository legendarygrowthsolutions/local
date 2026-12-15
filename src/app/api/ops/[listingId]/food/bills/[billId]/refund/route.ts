import { OpsRefundSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { refundFoodBill } from "@/services/festival/counter";

/** Cancel a food bill: every stall's part is voided; the counter hands the money back. */
export const POST = route<{ listingId: string; billId: string }>(async (req, { params }) => {
  const { listingId, billId } = await params;
  const ctx = await requireOpsApi(listingId);
  return refundFoodBill(ctx, billId, await body(req, OpsRefundSchema));
});
