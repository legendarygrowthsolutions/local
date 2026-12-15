import { OpsFoodGuestSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { foodGuest } from "@/services/festival/counter";

/** Who a food bill is for (booking code or mobile number): their member tags and what they bought. Changes nothing. */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return foodGuest(ctx, await body(req, OpsFoodGuestSchema));
});
