import { normaliseCardUid } from "@/contracts";
import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { getCard } from "@/services/festival/wallet";

export const GET = route<{ listingId: string; uid: string }>(async (_req, { params }) => {
  const { listingId, uid } = await params;
  return getCard(await requireOpsApi(listingId), normaliseCardUid(uid));
});
