import { notFound, redirect } from "next/navigation";
import { requireHostPage } from "@/lib/host-session";
import { ServiceError } from "@/services/errors";
import { getFestivalSetup } from "@/services/festival/setup";
import { FestivalSetupScreen } from "@/components/host/festival/festival-setup";

export const metadata = { title: "Event tools" };

/** Event tools for one listing: days and prices, season pass, tap cards, booths and menus, staff. */
export default async function FestivalSetupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireHostPage(`/host/listings/${id}/festival`);
  const setup = await getFestivalSetup(ctx, id).catch((e) => {
    if (e instanceof ServiceError && e.status === 404) notFound();
    // A manager who wasn't given this listing.
    if (e instanceof ServiceError && e.status === 403) redirect("/host?denied=1");
    throw e;
  });
  return <FestivalSetupScreen initial={setup} adminView={!!ctx.adminView} />;
}
