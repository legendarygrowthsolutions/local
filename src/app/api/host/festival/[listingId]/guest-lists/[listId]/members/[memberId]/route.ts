import { route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { removeGuest } from "@/services/festival/guest-lists";

type P = { listingId: string; listId: string; memberId: string };

export const DELETE = route<P>(async (_req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, listId, memberId } = await params;
  return removeGuest(ctx, listingId, listId, memberId);
});
