import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { guestLookup } from "@/services/festival/gate";

export const GET = route<{ listingId: string; bookingId: string }>(async (_req, { params }) => {
  const { listingId, bookingId } = await params;
  return guestLookup(await requireOpsApi(listingId), bookingId);
});
