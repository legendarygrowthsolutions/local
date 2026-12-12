import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { BoothItemPatchSchema, removeBoothItem, updateBoothItem } from "@/services/festival/setup";

type P = { listingId: string; boothId: string; itemId: string };

export const PATCH = route<P>(async (req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, boothId, itemId } = await params;
  return updateBoothItem(ctx, listingId, boothId, itemId, await body(req, BoothItemPatchSchema));
});

export const DELETE = route<P>(async (_req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, boothId, itemId } = await params;
  return removeBoothItem(ctx, listingId, boothId, itemId);
});
