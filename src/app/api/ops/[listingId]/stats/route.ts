import { requireUser, route } from "@/lib/api/handler";
import { opsFestivalStats } from "@/services/festival/stats";

/** GET ?day=YYYY-MM-DD → `{ stats, money }` for the event's team with the `stats` permission (401 signed out, 403 otherwise). */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const { listingId } = await params;
  return opsFestivalStats(await requireUser(), listingId, { day: req.nextUrl.searchParams.get("day") });
});
