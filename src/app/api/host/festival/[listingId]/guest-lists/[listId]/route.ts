import { GuestListInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { deleteGuestList, updateGuestList } from "@/services/festival/guest-lists";

type P = { listingId: string; listId: string };

export const PUT = route<P>(async (req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, listId } = await params;
  return updateGuestList(ctx, listingId, listId, await body(req, GuestListInputSchema));
});

export const DELETE = route<P>(async (_req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, listId } = await params;
  return deleteGuestList(ctx, listingId, listId);
});
