import { OpsRefundSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { refundEntry } from "@/services/festival/wallet";

export const POST = route<{ listingId: string; entryId: string }>(async (req, { params }) => {
  const { listingId, entryId } = await params;
  const ctx = await requireOpsApi(listingId);
  return refundEntry(ctx, entryId, await body(req, OpsRefundSchema));
});
