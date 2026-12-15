import { OpsAddonFindSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { addonGuests } from "@/services/festival/addon";

/** Who is at an event stall (booking code or mobile number) and what they hold of its add-on. Changes nothing. */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return addonGuests(ctx, await body(req, OpsAddonFindSchema));
});
