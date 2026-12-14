import Link from "next/link";
import { cn } from "@/lib/utils";

export function AdminPage({ title, sub, action, children, wide }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn("mx-auto flex flex-col gap-6 px-4 py-6 md:px-8 md:py-8", wide ? "max-w-[1400px]" : "max-w-[1180px]")}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-medium leading-tight md:text-[30px]">{title}</h1>
          {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/** Segmented tabs (wireframe 21). Pass `href` per tab — server pages can't hand functions to links. */
export function Tabs({
  tabs,
  active,
  className,
  allCounts,
}: {
  tabs: { id: string; label: string; count?: number; href: string }[];
  active: string;
  className?: string;
  /** Show every tab's count, not just the open one (while a search is on). */ allCounts?: boolean;
}) {
  return (
    <div className={cn("no-scrollbar flex gap-1 overflow-x-auto rounded-xl bg-field p-1", className)}>
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          scroll={false}
          aria-current={active === t.id ? "page" : undefined}
          className={cn("flex h-9 shrink-0 items-center rounded-lg px-3.5 text-sm font-semibold", active === t.id ? "bg-surface text-ink shadow-soft" : "text-muted hover:text-ink")}
        >
          {t.label}
          {t.count !== undefined && (allCounts || active === t.id) ? ` · ${t.count}` : ""}
        </Link>
      ))}
    </div>
  );
}

/** Class for a `Select` inside `FilterBar`. */
export const filterSelect = "h-11 w-44 rounded-xl border border-line-strong bg-surface px-3.5 text-sm";

/** "31–60 of 129" with Previous / Next. `href` builds the link for a page number. */
export function Pager({ page, pages, total, size, href, className }: { page: number; pages: number; total: number; size: number; href: (page: number) => string; className?: string }) {
  if (total === 0) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const btn = "rounded-lg border border-line-strong px-3 py-1.5 font-semibold";
  return (
    <nav className={cn("flex items-center justify-between gap-2 text-sm", className)} aria-label="Pagination">
      <span className="text-muted tabular-nums">
        {from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
      </span>
      {pages > 1 && (
        <span className="flex items-center gap-2">
          {page > 1 ? (
            <Link href={href(page - 1)} scroll={false} className={btn}>
              Previous
            </Link>
          ) : (
            <span className={cn(btn, "opacity-40")} aria-disabled>
              Previous
            </span>
          )}
          <span className="text-muted tabular-nums">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Link href={href(page + 1)} scroll={false} className={btn}>
              Next
            </Link>
          ) : (
            <span className={cn(btn, "opacity-40")} aria-disabled>
              Next
            </span>
          )}
        </span>
      )}
    </nav>
  );
}
