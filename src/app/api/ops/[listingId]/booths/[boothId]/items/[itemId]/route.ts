import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { removeMenuItem, updateMenuItem } from "@/services/festival/menu";
import { BoothItemPatchSchema } from "@/services/festival/setup";

type P = { listingId: string; boothId: string; itemId: string };

export const PATCH = route<P>(async (req, { params }) => {
  const { listingId, boothId, itemId } = await params;
  return updateMenuItem(await requireOpsApi(listingId), boothId, itemId, await body(req, BoothItemPatchSchema));
});

export const DELETE = route<P>(async (_req, { params }) => {
  const { listingId, boothId, itemId } = await params;
  return removeMenuItem(await requireOpsApi(listingId), boothId, itemId);
});
