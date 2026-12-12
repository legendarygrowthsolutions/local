import { normaliseCardUid, OpsCardTagSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { setCardTag } from "@/services/festival/wallet";

export const POST = route<{ listingId: string; uid: string }>(async (req, { params }) => {
  const { listingId, uid } = await params;
  const ctx = await requireOpsApi(listingId);
  return setCardTag(ctx, normaliseCardUid(uid), await body(req, OpsCardTagSchema));
});
