import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { orderEntry } from "@/services/festival/wallet";

/** One food order (or its refund), for reprinting its kitchen ticket. */
export const GET = route<{ listingId: string; entryId: string }>(async (_req, { params }) => {
  const { listingId, entryId } = await params;
  return orderEntry(await requireOpsApi(listingId), entryId);
});
