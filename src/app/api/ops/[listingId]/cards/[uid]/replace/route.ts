import { normaliseCardUid, OpsReplaceCardSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { replaceCard } from "@/services/festival/wallet";

export const POST = route<{ listingId: string; uid: string }>(async (req, { params }) => {
  const { listingId, uid } = await params;
  const ctx = await requireOpsApi(listingId);
  return replaceCard(ctx, normaliseCardUid(uid), await body(req, OpsReplaceCardSchema));
});
