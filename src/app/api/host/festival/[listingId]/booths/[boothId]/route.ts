import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { BoothPatchSchema, removeBooth, updateBooth } from "@/services/festival/setup";

type P = { listingId: string; boothId: string };

export const PATCH = route<P>(async (req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, boothId } = await params;
  return updateBooth(ctx, listingId, boothId, await body(req, BoothPatchSchema));
});

/** 409 `has_history` when the booth was ever used: switch it off (PATCH `active: false`) instead. */
export const DELETE = route<P>(async (_req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, boothId } = await params;
  return removeBooth(ctx, listingId, boothId);
});
