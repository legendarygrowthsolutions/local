"use client";

import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { ArrowLeft, ScanLine } from "lucide-react";
import { confirmLeave } from "@/lib/unsaved-changes";
import { cn } from "@/lib/utils";
import type { EventWorkspace } from "@/services/event-workspace";
import { ListingStatus } from "./bits";
import { urlId } from "@/lib/url-id";

// Tabs every event has (when the role allows them), so switching events can keep you on the same one.
const PORTABLE = ["/bookings", "/checkin", "/reports", "/discounts", "/edit", "/festival"];

/** The event workspace header: back to all listings, the event switcher, the switch to the staff view and the tabs. */
export function EventWorkspaceNav({ data, opsHref }: { data: EventWorkspace; opsHref?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const base = `/host/listings/${urlId(data.event.id)}`;
  const suffix = pathname.startsWith(base) ? pathname.slice(base.length) : "";
  // The longest matching tab wins, so /festival/stats is "Live stats" and not "Event tools".
  const active = [...data.tabs].sort((a, b) => b.suffix.length - a.suffix.length).find((t) => suffix === t.suffix || suffix.startsWith(t.suffix + "/"));

  const guard = (e: React.MouseEvent) => {
    if (!confirmLeave()) e.preventDefault();
  };
  const switchTo = (id: string) => {
    if (id === data.event.id || !confirmLeave()) return;
    // Same tab on the other event where every event has it; otherwise its first tab.
    router.push(`/host/listings/${urlId(id)}${PORTABLE.includes(suffix) ? suffix : ""}`);
  };

  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-3 px-4 pt-5 md:px-8">
        <Link href="/host/listings" onClick={guard} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-4" /> All listings
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="truncate font-display text-[26px] font-medium leading-tight md:text-[30px]">{data.event.title}</h1>
            <ListingStatus status={data.event.status} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {opsHref && (
              <Link
                href={opsHref}
                onClick={guard}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
              >
                <ScanLine className="size-4" aria-hidden /> Staff view
              </Link>
            )}
            {data.events.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-muted">
                <span className="max-sm:sr-only">Switch event</span>
                <Select
                  value={data.event.id}
                  onChange={(val) => switchTo(val)}
                  aria-label="Switch event"
                  className="h-10 max-w-72 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold text-ink outline-none focus:border-brand"
                >
                  {data.events.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        </div>
        <nav aria-label="Event sections" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:px-0">
          {data.tabs.map((t) => {
            const on = active?.key === t.key;
            return (
              <Link
                key={t.key}
                href={base + t.suffix}
                onClick={guard}
                aria-current={on ? "page" : undefined}
                className={cn("-mb-px flex h-11 shrink-0 items-center border-b-2 px-3 text-sm font-semibold transition-colors", on ? "border-brand text-brand-ink" : "border-transparent text-muted hover:text-ink")}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
