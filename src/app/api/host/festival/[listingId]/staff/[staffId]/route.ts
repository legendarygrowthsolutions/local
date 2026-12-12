import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { EventStaffPatchSchema, removeStaff, updateStaff } from "@/services/festival/setup";

type P = { listingId: string; staffId: string };

export const PATCH = route<P>(async (req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, staffId } = await params;
  return updateStaff(ctx, listingId, staffId, await body(req, EventStaffPatchSchema));
});

export const DELETE = route<P>(async (_req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, staffId } = await params;
  return removeStaff(ctx, listingId, staffId);
});
