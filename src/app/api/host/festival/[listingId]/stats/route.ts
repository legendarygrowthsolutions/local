import { route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { hostFestivalStats } from "@/services/festival/stats";

/** GET ?day=YYYY-MM-DD → `{ stats, money }`. `money: false` (managers) means the rupee figures are zeroed. */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const { listingId } = await params;
  return hostFestivalStats(await requireHostApi(), listingId, { day: req.nextUrl.searchParams.get("day") });
});
