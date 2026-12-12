import { BoothItemInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { addBoothItem } from "@/services/festival/setup";

export const POST = route<{ listingId: string; boothId: string }>(async (req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, boothId } = await params;
  return addBoothItem(ctx, listingId, boothId, await body(req, BoothItemInputSchema));
});
