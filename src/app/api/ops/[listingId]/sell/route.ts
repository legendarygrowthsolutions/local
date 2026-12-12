import { OpsSellSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { sellAtCounter } from "@/services/festival/sales";

export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return sellAtCounter(ctx, await body(req, OpsSellSchema));
});
