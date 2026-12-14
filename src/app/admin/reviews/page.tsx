import { Select } from "@/components/ui/select";
import Link from "next/link";
import { requireAdminPage } from "@/lib/guards";
import { or404 } from "@/lib/or404";
import { REVIEW_SOURCE_LABEL, REVIEW_SOURCES, REVIEW_TARGET_KINDS, REVIEW_TARGET_LABEL, ReviewAdminQuerySchema, type ReviewAdminQuery } from "@/contracts";
import { adminRatingSources, adminReviews } from "@/services/reviews-admin";
import { AdminPage, Tabs } from "@/components/admin/page-bits";
import { EmptyState } from "@/components/ui/states";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AddReviewButton, ReviewsTable } from "./reviews-table";
import { AddSourceButton, SourcesTable } from "./sources-table";

export const metadata = { title: "Reviews & ratings" };

const sel = "h-10 rounded-xl border border-line-strong bg-surface px-3 text-sm";

export default async function ReviewsAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]).filter(([, v]) => v));
  const parsed = ReviewAdminQuerySchema.safeParse(raw);
  const query: ReviewAdminQuery = parsed.success ? parsed.data : {};
  const sources = query.tab === "sources";
  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...query, ...patch })) if (v !== undefined && v !== "") p.set(k, String(v));
    return `/admin/reviews?${p.toString()}`;
  };
  // Tabs keep the filters but start again at page 1.
  const tabHref = (tab: string) => qs({ tab, page: undefined });

  const reviews = sources ? null : await or404(adminReviews(query));
  const ratings = sources ? await or404(adminRatingSources(query)) : null;
  const data = reviews ?? ratings!;
  const counts = reviews?.counts;

  return (
    <AdminPage
      title={reviews?.focus ? `Reviews of ${reviews.focus.name}` : "Reviews & ratings"}
      sub="Publish or hide reviews, add ones from other sites with their link, and keep each source's rating (KheloMore, a Google Business Profile link). Only published reviews count towards ratings."
      action={sources ? <AddSourceButton /> : <AddReviewButton />}
      wide
    >
      <Tabs
        active={reviews?.tab ?? "sources"}
        tabs={[
          { id: "unpublished", label: "Unpublished", count: counts?.unpublished, href: tabHref("unpublished") },
          { id: "published", label: "Published", count: counts?.published, href: tabHref("published") },
          { id: "all", label: "All reviews", href: tabHref("all") },
          { id: "sources", label: "Rating sources", count: ratings?.total, href: tabHref("sources") },
        ]}
      />

      <form method="get" action="/admin/reviews" className="flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-surface p-3">
        <input type="hidden" name="tab" value={query.tab ?? "unpublished"} />
        {!sources && <input name="q" defaultValue={query.q ?? ""} placeholder="Search author or text" className={cn(sel, "min-w-[14rem] flex-1")} />}
        <Select name="kind" defaultValue={query.kind ?? ""} className={sel} aria-label="Reviewed thing">
          <option value="">Venues, events, brands, places</option>
          {REVIEW_TARGET_KINDS.map((k) => (
            <option key={k} value={k}>
              {REVIEW_TARGET_LABEL[k]}s
            </option>
          ))}
        </Select>
        <Select name="source" defaultValue={query.source ?? ""} className={sel} aria-label="Source">
          <option value="">Any source</option>
          {REVIEW_SOURCES.map((s) => (
            <option key={s} value={s}>
              {REVIEW_SOURCE_LABEL[s]}
            </option>
          ))}
        </Select>
        {!sources && (
          <Select name="rating" defaultValue={query.rating ?? ""} className={sel} aria-label="Stars">
            <option value="">Any stars</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} star{n === 1 ? "" : "s"}
              </option>
            ))}
          </Select>
        )}
        {query.target && <input type="hidden" name="target" value={query.target} />}
        <button className={buttonVariants({ size: "sm" })}>Filter</button>
        <Link href={`/admin/reviews?tab=${query.tab ?? "unpublished"}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>
          Clear
        </Link>
      </form>
      {!parsed.success && <p className="text-sm text-danger">Some filters weren&apos;t valid and were ignored.</p>}
      {reviews?.focus && (
        <p className="text-sm text-muted">
          {REVIEW_TARGET_LABEL[reviews.focus.kind]} · {reviews.focus.sub} ·{" "}
          {reviews.focus.rating != null ? `rated ${reviews.focus.rating.toFixed(2)} from ${reviews.focus.ratingCount.toLocaleString("en-IN")}` : "no rating yet"}
          {" · "}
          <Link href={qs({ target: undefined, kind: undefined, page: undefined })} className="text-brand hover:underline">
            Show every target
          </Link>
        </p>
      )}

      <p className="text-sm text-muted">
        {data.total.toLocaleString("en-IN")} {sources ? `rating source${data.total === 1 ? "" : "s"}` : `review${data.total === 1 ? "" : "s"}`}
        {data.pages > 1 && ` · page ${data.page} of ${data.pages}`}
      </p>

      {reviews &&
        (reviews.rows.length === 0 ? (
          <EmptyState
            title={reviews.tab === "unpublished" ? "Nothing waiting" : "No reviews match"}
            body={reviews.tab === "unpublished" ? "Every review has been published or removed." : "Try fewer filters, or add a review."}
          />
        ) : (
          <ReviewsTable rows={reviews.rows} />
        ))}
      {ratings &&
        (ratings.rows.length === 0 ? (
          <EmptyState title="No rating sources match" body="KheloMore ratings arrive with npm run venues:import. Add a Google profile link or another site's rating with “Add rating source”." />
        ) : (
          <SourcesTable rows={ratings.rows} />
        ))}

      {data.pages > 1 && (
        <nav className="flex justify-center gap-2" aria-label="Pages">
          {data.page > 1 && (
            <Link href={qs({ page: data.page - 1 })} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Previous
            </Link>
          )}
          {data.page < data.pages && (
            <Link href={qs({ page: data.page + 1 })} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Next
            </Link>
          )}
        </nav>
      )}
    </AdminPage>
  );
}
