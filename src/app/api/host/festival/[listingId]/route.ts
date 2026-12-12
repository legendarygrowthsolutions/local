import { FestivalSetupInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { getFestivalSetup, saveFestivalSetup } from "@/services/festival/setup";

type P = { listingId: string };

/** Everything the Event tools screens show for one listing (`FestivalSetup`). */
export const GET = route<P>(async (_req, { params }) => getFestivalSetup(await requireHostApi(), (await params).listingId));

/** Save on / off, wallet settings, the price grid and the pass tiers in one go. Answers the fresh `FestivalSetup`. */
export const PUT = route<P>(async (req, { params }) => {
  const ctx = await requireHostApi();
  return saveFestivalSetup(ctx, (await params).listingId, await body(req, FestivalSetupInputSchema));
});
