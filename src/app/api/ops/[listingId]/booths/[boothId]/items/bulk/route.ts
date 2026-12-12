import { BoothItemBulkSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { addMenuItems } from "@/services/festival/menu";

type P = { listingId: string; boothId: string };

export const POST = route<P>(async (req, { params }) => {
  const { listingId, boothId } = await params;
  return addMenuItems(await requireOpsApi(listingId), boothId, await body(req, BoothItemBulkSchema));
});
