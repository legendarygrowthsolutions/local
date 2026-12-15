import { OpsAddonUseSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { useAddon } from "@/services/festival/addon";

/** Take units of an event stall's add-on from a guest's ticket (events without tap cards). Once per request. */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return useAddon(ctx, await body(req, OpsAddonUseSchema));
});
