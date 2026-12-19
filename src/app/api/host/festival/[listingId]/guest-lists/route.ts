import { GuestListInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { createGuestList, getGuestLists } from "@/services/festival/guest-lists";

type P = { listingId: string };

/** The event's guest lists with their people (`GuestListsSetup`). */
export const GET = route<P>(async (_req, { params }) => getGuestLists(await requireHostApi(), (await params).listingId));

export const POST = route<P>(async (req, { params }) => {
  const ctx = await requireHostApi();
  return createGuestList(ctx, (await params).listingId, await body(req, GuestListInputSchema));
});
