import { EventStaffInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { addStaff } from "@/services/festival/setup";

/** Add by phone. A number that was removed earlier comes back on its old row. */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireHostApi();
  return addStaff(ctx, (await params).listingId, await body(req, EventStaffInputSchema));
});
