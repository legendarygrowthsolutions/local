import { BoothInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { addBooth } from "@/services/festival/setup";

export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireHostApi();
  return addBooth(ctx, (await params).listingId, await body(req, BoothInputSchema));
});
