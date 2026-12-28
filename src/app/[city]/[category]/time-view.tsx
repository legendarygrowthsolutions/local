import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ListingCard as Card } from "@/contracts";
import { ListingCard } from "@/components/listing/listing-card";
import { EmptyState } from "@/components/ui/states";
import { breadcrumbs, JsonLd } from "@/lib/seo";
import { itemList } from "@/lib/seo-itemlist";
import { cn } from "@/lib/utils";
import { currentMonthSlug, MONTH_PREFIX, WINDOW_LABEL, type TimeWindow } from "@/services/time-pages";

export interface Crumb {
  name: string;
  path: string;
}

/** "Browse by date": links to the time-window pages and this month's page. */
export function BrowseByDate({
  city,
  active,
  monthHref,
  windows = ["today", "this-weekend"],
  extra,
  className,
}: {
  city: string;
  /** The window or month slug of the current page, highlighted. */
  active?: string;
  /** Defaults to the city-wide current month; null hides the month link. */
  monthHref?: string | null;
  windows?: TimeWindow[];
  /** A seasonal page (New Year), shown first. */
  extra?: { href: string; label: string } | null;
  className?: string;
}) {
  const month = currentMonthSlug();
  const links = [
    ...(extra ? [{ id: extra.href, href: extra.href, label: extra.label }] : []),
    ...windows.map((w) => ({ id: w, href: `/${city}/${w}`, label: WINDOW_LABEL[w] })),
    ...(monthHref === null ? [] : [{ id: month, href: monthHref ?? `/${city}/${MONTH_PREFIX}/${month}`, label: "This month" }]),
  ];
  return (
    <nav aria-label="Browse by date" className={cn("no-scrollbar flex items-center gap-2 overflow-x-auto px-5 md:px-0", className)}>
      <span className="shrink-0 text-[13px] font-medium text-muted">Browse by date</span>
      {links.map((l) => (
        <Link
          key={l.id}
          href={l.href}
          aria-current={active === l.id ? "page" : undefined}
          className={cn(
            "inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-[13px] font-semibold transition-colors",
            active === l.id ? "border-ink bg-ink text-surface" : "border-line-strong bg-surface hover:border-ink/30",
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** Server-rendered listing page for a time window or a month: header, date links, card grid, JSON-LD. */
export function TimeView({
  city,
  title,
  blurb,
  hero,
  crumbs,
  path,
  items,
  dateNav,
  monthNav,
  empty,
  children,
}: {
  city: string;
  title: string;
  blurb?: string;
  /** Replaces the plain header (breadcrumb, title, blurb). It must hold the page's h1. */
  hero?: React.ReactNode;
  crumbs: Crumb[];
  path: string;
  items: Card[];
  dateNav?: React.ReactNode;
  monthNav?: { prev: { href: string; label: string } | null; next: { href: string; label: string } | null };
  empty: { title: string; body: string; action?: { href: string; label: string } };
  /** Shown under the results. */
  children?: React.ReactNode;
}) {
  const events = items.filter((c) => c.kind === "event").length;
  const venues = items.length - events;
  const count = [events && `${events} ${events === 1 ? "event" : "events"}`, venues && `${venues} ${venues === 1 ? "venue" : "venues"}`].filter(Boolean).join(" · ");

  return (
    <main className="mx-auto flex max-w-[1280px] flex-col gap-4 pb-8 pt-4 md:px-8 md:pt-8">
      <JsonLd data={breadcrumbs(crumbs)} />
      {items.length > 0 && <JsonLd data={itemList(items, { name: title, path })} />}

      {hero ?? (
        <div className="flex flex-col gap-1 px-5 md:px-0">
          <nav aria-label="Breadcrumb" className="mb-1 flex items-center gap-1 text-sm text-muted max-md:hidden">
            {crumbs.map((c, i) => (
              <span key={c.path} className="inline-flex items-center gap-1">
                {i > 0 && <ChevronRight className="size-3.5" />}
                {i < crumbs.length - 1 ? (
                  <Link href={c.path} className="hover:text-ink">
                    {c.name}
                  </Link>
                ) : (
                  <span className="text-ink">{c.name}</span>
                )}
              </span>
            ))}
          </nav>
          <div className="flex min-h-11 items-center gap-1.5 md:items-end md:gap-4">
            <Link href={crumbs.length > 1 ? crumbs[crumbs.length - 2].path : `/${city}`} aria-label="Back" className="-ml-2.5 grid size-11 flex-none place-items-center text-ink md:hidden">
              <ChevronLeft className="size-[24px]" strokeWidth={1.8} />
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-2xl font-medium md:text-4xl">{title}</h1>
              {blurb && <p className="mt-1 text-muted max-md:hidden">{blurb}</p>}
            </div>
          </div>
        </div>
      )}

      {dateNav}

      <p className="px-5 text-[13px] text-muted md:px-0">{items.length ? <b className="text-ink">{count}</b> : "Nothing listed yet"}</p>

      {items.length === 0 ? (
        <div className="px-5 md:px-0">
          <EmptyState
            title={empty.title}
            body={empty.body}
            action={
              empty.action && (
                <Link href={empty.action.href} className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-semibold text-surface">
                  {empty.action.label}
                </Link>
              )
            }
          />
        </div>
      ) : (
        <>
          <h2 className="sr-only">Results</h2>
          <div className="grid grid-cols-1 gap-y-6 px-5 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-8 md:px-0 lg:grid-cols-3">
            {items.map((c, i) => (
              <ListingCard key={c.id} card={c} layout="feature" priority={i < 2} />
            ))}
          </div>
        </>
      )}

      {monthNav && (monthNav.prev || monthNav.next) && (
        <nav aria-label="Other months" className="flex items-center justify-between gap-3 px-5 pt-4 md:px-0">
          {monthNav.prev ? (
            <Link href={monthNav.prev.href} rel="prev" className="inline-flex h-10 items-center gap-1 rounded-full border border-line-strong bg-surface px-3.5 text-sm font-semibold hover:border-ink/30">
              <ChevronLeft className="size-4" /> {monthNav.prev.label}
            </Link>
          ) : (
            <span />
          )}
          {monthNav.next && (
            <Link href={monthNav.next.href} rel="next" className="inline-flex h-10 items-center gap-1 rounded-full border border-line-strong bg-surface px-3.5 text-sm font-semibold hover:border-ink/30">
              {monthNav.next.label} <ChevronRight className="size-4" />
            </Link>
          )}
        </nav>
      )}

      {children}
    </main>
  );
}
