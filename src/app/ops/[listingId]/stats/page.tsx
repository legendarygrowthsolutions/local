import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { OpsAdminBar } from "@/components/ops/admin-bar";
import { requireOpsPage } from "@/lib/ops-session";
import { BoothStatsDashboard } from "@/components/festival-stats/booth-stats";
import { FestivalStatsDashboard } from "@/components/festival-stats/festival-stats";
import { seesBoothStats } from "@/lib/ops/tabs";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";
import { cn } from "@/lib/utils";
import { repo } from "@/repositories";
import { canWorkBooth } from "@/services/festival/ops-context";

export const metadata = { title: "Stats" };

/**
 * `/ops/[listingId]/stats`: with `?booth=` that counter's own figures, for whoever works it; without, the live dashboard
 * of the whole event, for on-site supervisors (the `stats` permission). Someone without it lands on their first counter. No exports here.
 */
export default async function OpsStatsPage({ params, searchParams }: { params: Promise<{ listingId: string }>; searchParams: Promise<{ booth?: string | string[] }> }) {
  const listingId = await realId((await params).listingId, ["listings"]);
  const asked = (await searchParams).booth;
  const base = `/ops/${urlId(listingId)}/stats`;
  const ctx = await requireOpsPage(listingId, typeof asked === "string" ? `${base}?booth=${encodeURIComponent(asked)}` : base);
  const wholeEvent = ctx.permissions.includes("stats");
  const mine = (await repo.festival.booths.listByListing(listingId, { activeOnly: true })).filter((b) => canWorkBooth(ctx, b.id) && seesBoothStats(b.type, ctx.permissions));
  const booth = mine.find((b) => b.id === asked) ?? (wholeEvent ? null : mine[0] ?? null);
  const views = booth && wholeEvent ? [{ href: `${base}?booth=${encodeURIComponent(booth.id)}`, label: booth.name, on: true }, { href: base, label: "Whole event", on: false }] : [];
  return (
    <main className="mx-auto flex min-h-dvh max-w-[1180px] flex-col gap-5 px-4 py-4 md:px-8 md:py-6">
      {ctx.adminView && <OpsAdminBar listingId={listingId} title={ctx.listing.title} asStaff={ctx.asStaff ? (ctx.staff?.name ?? "a staff member") : null} />}
      <header className="flex items-center gap-3">
        <Link href={`/ops/${urlId(listingId)}`} aria-label="Back to the staff portal" className="grid size-11 shrink-0 place-items-center rounded-full border border-line-strong bg-surface">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-medium leading-tight">Stats</h1>
          <p className="truncate text-sm text-muted">{booth ? `${booth.name} · ${ctx.listing.title}` : ctx.listing.title}</p>
        </div>
      </header>
      {views.length > 0 && (
        <nav aria-label="Which stats" className="flex gap-2">
          {views.map((v) => (
            <Link key={v.href} href={v.href} aria-current={v.on ? "page" : undefined} className={cn("flex h-11 min-w-0 items-center rounded-xl px-4 text-sm font-semibold", v.on ? "bg-brand text-on-brand" : "shrink-0 bg-field text-ink-2")}>
              <span className="truncate">{v.label}</span>
            </Link>
          ))}
        </nav>
      )}
      {booth ? (
        <BoothStatsDashboard key={booth.id} listingId={listingId} boothId={booth.id} />
      ) : wholeEvent ? (
        <FestivalStatsDashboard endpoint={`/api/ops/${listingId}/stats`} />
      ) : (
        <p className="rounded-2xl border border-line bg-surface px-4 py-6 text-sm text-muted">
          <b className="text-ink">You don&apos;t have access to stats for this event.</b> Ask the organiser to check your counters and permissions.
        </p>
      )}
    </main>
  );
}
