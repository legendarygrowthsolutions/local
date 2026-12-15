import { notFound, redirect } from "next/navigation";
import { requireHostPage } from "@/lib/host-session";
import { ServiceError } from "@/services/errors";
import { hostFestivalAccess } from "@/services/festival/stats";
import { PageHead } from "@/components/host/host-shell";
import { FestivalStatsDashboard } from "@/components/festival-stats/festival-stats";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Event stats" };

/** Live stats, the staff handover, CSV exports and the activity log for one multi-day event. */
export default async function FestivalStatsPage({ params }: { params: Promise<{ id: string }> }) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/festival/stats`);
  const { money } = await hostFestivalAccess(ctx, id).catch((e) => {
    if (e instanceof ServiceError && e.status === 404) notFound();
    // A manager who wasn't given this listing.
    if (e instanceof ServiceError && e.status === 403) redirect("/host?denied=1");
    throw e;
  });
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <PageHead
        title="Live stats"
        sub={money ? "Sales, the gate, tap cards, stalls and what each staff member collected. Updates on its own." : "The gate, add-ons and stalls. Your role doesn't show money."}
      />
      <FestivalStatsDashboard endpoint={`/api/host/festival/${id}/stats`} exportBase={`/api/host/festival/${id}/export`} auditEndpoint={`/api/host/festival/${id}/audit`} />
    </div>
  );
}
