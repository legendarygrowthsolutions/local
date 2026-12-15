import { OpsAddonSellSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { sellAddon } from "@/services/festival/addon";

/** Sell an event stall's add-on for today and use it at once (events without tap cards). Once per request. */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return sellAddon(ctx, await body(req, OpsAddonSellSchema));
});
