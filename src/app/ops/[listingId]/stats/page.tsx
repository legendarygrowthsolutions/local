import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { OpsAdminBar } from "@/components/ops/admin-bar";
import { requireOpsPage } from "@/lib/ops-session";
import { FestivalStatsDashboard } from "@/components/festival-stats/festival-stats";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Stats" };

/** `/ops/[listingId]/stats`: the live dashboard for on-site supervisors (the `stats` permission). No exports here. */
export default async function OpsStatsPage({ params }: { params: Promise<{ listingId: string }> }) {
  const listingId = await realId((await params).listingId, ["listings"]);
  const ctx = await requireOpsPage(listingId, `/ops/${urlId(listingId)}/stats`);
  const allowed = ctx.permissions.includes("stats");
  return (
    <main className="mx-auto flex min-h-dvh max-w-[1180px] flex-col gap-5 px-4 py-4 md:px-8 md:py-6">
      {ctx.adminView && <OpsAdminBar listingId={listingId} title={ctx.listing.title} asStaff={ctx.asStaff ? (ctx.staff?.name ?? "a staff member") : null} />}
      <header className="flex items-center gap-3">
        <Link href={`/ops/${urlId(listingId)}`} aria-label="Back to the staff portal" className="grid size-11 shrink-0 place-items-center rounded-full border border-line-strong bg-surface">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-medium leading-tight">Stats</h1>
          <p className="truncate text-sm text-muted">{ctx.listing.title}</p>
        </div>
      </header>
      {allowed ? (
        <FestivalStatsDashboard endpoint={`/api/ops/${listingId}/stats`} />
      ) : (
        <p className="rounded-2xl border border-line bg-surface px-4 py-6 text-sm text-muted">
          <b className="text-ink">You don&apos;t have access to stats for this event.</b> Ask the organiser to add “See stats” to your permissions.
        </p>
      )}
    </main>
  );
}
