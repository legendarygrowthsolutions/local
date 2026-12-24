"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import { Ban, Bell, CalendarClock, CheckCircle2, ChevronLeft, Megaphone, PencilLine, Settings2, Sparkles, Ticket, Undo2, UserX } from "lucide-react";
import { useInbox, useMarkInboxRead } from "@/lib/api/hooks";
import type { InboxEntry } from "@/services/inbox";
import { cn } from "@/lib/utils";

const ICONS: Record<string, typeof Bell> = {
  guest_confirmed: CheckCircle2,
  guest_cancelled: Ban,
  guest_rescheduled: CalendarClock,
  guest_updated: PencilLine,
  guest_no_show: UserX,
  guest_payment_refunded: Undo2,
  host_new_booking: Ticket,
  host_cancelled: Ban,
  host_rescheduled: CalendarClock,
  broadcast: Megaphone,
  promo: Sparkles,
};

const ago = (iso: string) => {
  const ms = Date.now() - Date.parse(iso);
  return ms < 60_000 ? "Just now" : `${formatDistanceToNowStrict(new Date(iso))} ago`;
};

export function InboxList() {
  const router = useRouter();
  const q = useInbox();
  const mark = useMarkInboxRead();
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = q.data?.pages[0]?.unread ?? 0;

  const open = (it: InboxEntry) => {
    if (!it.read) mark.mutate([it.id]);
    if (it.href) router.push(it.href);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex h-11 items-center gap-1.5">
        <Link href="/me" aria-label="Back to profile" className="-ml-2.5 grid size-11 place-items-center lg:hidden">
          <ChevronLeft className="size-[24px]" strokeWidth={1.8} />
        </Link>
        <h1 className="font-display text-[30px] font-medium md:text-4xl">Inbox</h1>
        <div className="ml-auto flex items-center gap-1">
          {unread > 0 && (
            <button type="button" onClick={() => mark.mutate("all")} disabled={mark.isPending} className="h-10 rounded-xl px-3 text-sm font-semibold text-brand hover:bg-field">
              Mark all read
            </button>
          )}
          <Link href="/me/notifications" aria-label="Notification settings" className="grid size-10 place-items-center rounded-xl text-muted hover:bg-field hover:text-ink">
            <Settings2 className="size-[20px]" strokeWidth={1.8} />
          </Link>
        </div>
      </div>

      {q.isPending ? (
        <ul aria-busy className="overflow-hidden rounded-[20px] border border-line bg-surface">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex gap-3 border-b border-line px-4 py-4 last:border-0">
              <span className="size-9 flex-none animate-pulse rounded-full bg-field" />
              <span className="flex flex-1 flex-col gap-2">
                <span className="h-4 w-1/3 animate-pulse rounded bg-field" />
                <span className="h-3.5 w-2/3 animate-pulse rounded bg-field" />
              </span>
            </li>
          ))}
        </ul>
      ) : q.isError ? (
        <div className="flex flex-col items-start gap-3 rounded-[20px] border border-line bg-surface p-5">
          <p className="text-sm text-danger">{q.error.message}</p>
          <button type="button" onClick={() => q.refetch()} className="text-sm font-semibold text-brand">
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[20px] border border-line bg-surface px-6 py-12 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-tint text-brand">
            <Bell className="size-[22px]" strokeWidth={1.8} aria-hidden />
          </span>
          <p className="text-[15px] font-semibold">Nothing here yet</p>
          <p className="max-w-xs text-sm text-muted">Booking confirmations, changes and cancellations will show up here.</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-[20px] border border-line bg-surface">
          {items.map((it) => {
            const Icon = ICONS[it.kind] ?? Bell;
            return (
              <li key={it.id} className="border-b border-line last:border-0">
                <button
                  type="button"
                  onClick={() => open(it)}
                  className={cn("flex w-full gap-3 px-4 py-3.5 text-left transition-colors hover:bg-field/60", !it.read && "bg-tint/40")}
                >
                  <span className={cn("grid size-9 flex-none place-items-center rounded-full", it.read ? "bg-field text-muted" : "bg-tint text-brand")}>
                    <Icon className="size-[18px]" strokeWidth={1.8} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={cn("min-w-0 flex-1 truncate text-[15px]", it.read ? "font-medium" : "font-semibold")}>{it.title}</span>
                      <time dateTime={it.createdAt} className="flex-none text-xs text-muted">
                        {ago(it.createdAt)}
                      </time>
                    </span>
                    {it.body && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{it.body}</span>}
                  </span>
                  {!it.read && <span className="mt-2 size-2 flex-none rounded-full bg-brand" aria-label="Unread" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {q.hasNextPage && (
        <button type="button" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage} className="self-center rounded-xl px-4 py-2.5 text-sm font-semibold text-brand hover:bg-field">
          {q.isFetchingNextPage ? "Loading…" : "Show older"}
        </button>
      )}
    </div>
  );
}
