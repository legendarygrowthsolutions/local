import { GuestListAddSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { addGuests } from "@/services/festival/guest-lists";

type P = { listingId: string; listId: string };

/** Add people from pasted lines ("98765 43210, Asha Rao"). Answers `GuestListAddResult`. */
export const POST = route<P>(async (req, { params }) => {
  const ctx = await requireHostApi();
  const { listingId, listId } = await params;
  return addGuests(ctx, listingId, listId, await body(req, GuestListAddSchema));
});
