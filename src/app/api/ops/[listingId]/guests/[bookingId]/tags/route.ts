import { OpsGuestTagSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { setGuestTag } from "@/services/festival/boxoffice";

/** POST { tag, on }: give or remove a member tag for the guest behind a booking. */
export const POST = route<{ listingId: string; bookingId: string }>(async (req, { params }) => {
  const { listingId, bookingId } = await params;
  const ctx = await requireOpsApi(listingId);
  return setGuestTag(ctx, bookingId, await body(req, OpsGuestTagSchema));
});
