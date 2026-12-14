import { BroadcastInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { sendBroadcast } from "@/services/broadcasts";

/** POST /api/admin/broadcasts — send to every inbox in the audience. */
export const POST = route(async (req) => {
  const admin = await requireAdmin();
  return { broadcast: await sendBroadcast(admin, await body(req, BroadcastInputSchema)) };
});
