import { HoldRequestSchema } from "@/contracts";
import { body, requireUser, route } from "@/lib/api/handler";
import { conflict } from "@/services/errors";
import { SPORTS_BOOKING_PARTNER, sportsBookedElsewhere } from "@/lib/sports-booking";
import { holdBooking } from "@/services/bookings";
import { readUnlock } from "@/lib/private-unlock";

export const POST = route(async (req) => {
  const u = await requireUser();
  const hold = await body(req, HoldRequestSchema);
  // The venue pages already send people away; this stops a court being held by calling the API directly.
  if (hold.kind === "venue" && sportsBookedElsewhere()) throw conflict(`Courts are booked on ${SPORTS_BOOKING_PARTNER} for now.`, "booked_elsewhere");
  // A password-protected private event also needs the guest's unlock cookie.
  const unlock = hold.kind === "listing" && hold.shareToken ? await readUnlock(hold.targetId) : null;
  return { booking: await holdBooking(u.id, hold, new Date(), unlock) };
});
