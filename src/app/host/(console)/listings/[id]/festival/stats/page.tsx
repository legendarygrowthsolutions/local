import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireHostPage } from "@/lib/host-session";
import { ServiceError } from "@/services/errors";
import { hostFestivalAccess } from "@/services/festival/stats";
import { PageHead } from "@/components/host/host-shell";
import { FestivalStatsDashboard } from "@/components/festival-stats/festival-stats";

export const metadata = { title: "Event stats" };

/** Live stats, the staff handover, CSV exports and the activity log for one multi-day event. */
export default async function FestivalStatsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireHostPage(`/host/listings/${id}/festival/stats`);
  const { listing, money } = await hostFestivalAccess(ctx, id).catch((e) => {
    if (e instanceof ServiceError && e.status === 404) notFound();
    // A manager who wasn't given this listing.
    if (e instanceof ServiceError && e.status === 403) redirect("/host?denied=1");
    throw e;
  });
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <PageHead
        title={`${listing.title}: stats`}
        sub={money ? "Sales, the gate, tap cards, stalls and what each staff member collected. Updates on its own." : "The gate, add-ons and stalls. Money is visible to the owner only."}
        action={
          <Link href={`/host/listings/${id}/festival`} className="inline-flex h-10 items-center rounded-full border border-line-strong px-4 text-sm font-semibold hover:border-ink/30">
            Event tools
          </Link>
        }
      />
      <FestivalStatsDashboard endpoint={`/api/host/festival/${id}/stats`} exportBase={`/api/host/festival/${id}/export`} auditEndpoint={`/api/host/festival/${id}/audit`} />
    </div>
  );
}
