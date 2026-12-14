import { BroadcastInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { sendTestBroadcast } from "@/services/broadcasts";

/** POST /api/admin/broadcasts/test — put the message in your own inbox only. */
export const POST = route(async (req) => {
  const admin = await requireAdmin();
  return sendTestBroadcast(admin, await body(req, BroadcastInputSchema));
});
