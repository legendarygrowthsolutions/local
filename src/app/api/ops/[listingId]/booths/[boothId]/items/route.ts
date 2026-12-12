import { BoothItemInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { addMenuItem, boothMenu } from "@/services/festival/menu";

type P = { listingId: string; boothId: string };

export const GET = route<P>(async (_req, { params }) => {
  const { listingId, boothId } = await params;
  return boothMenu(await requireOpsApi(listingId), boothId);
});

export const POST = route<P>(async (req, { params }) => {
  const { listingId, boothId } = await params;
  return addMenuItem(await requireOpsApi(listingId), boothId, await body(req, BoothItemInputSchema));
});
