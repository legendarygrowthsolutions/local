import { route } from "@/lib/api/handler";
import { getSessionUser } from "@/lib/session";
import { NO_HELD_ENTRY } from "@/lib/festival/cart";
import { heldEntry } from "@/services/festival";

/**
 * Entry the signed-in visitor already holds for a multi-day event (a pass, or day entry per day)
 * from their confirmed bookings, so the ticket picker can offer add-ons only. Says nothing about
 * anyone else; signed out (or for a listing that isn't such an event) it's simply "nothing held".
 */
export const GET = route<{ id: string }>(async (_req, { params }) => {
  const { id } = await params;
  const user = await getSessionUser();
  return { held: user ? await heldEntry(id, user.id) : NO_HELD_ENTRY };
});
