"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { Bell } from "lucide-react";
import { useInboxUnread } from "@/lib/api/hooks";
import { cn } from "@/lib/utils";

/** Unread count as a badge label: "9+" past nine. */
export const unreadLabel = (n: number) => (n > 9 ? "9+" : String(n));

/** The header bell: opens the inbox, with the unread count. Only rendered for signed-in users. */
export function InboxBell({ className }: { className?: string }) {
  const pathname = usePathname();
  const { data: unread = 0 } = useInboxUnread(true);
  const active = pathname.startsWith("/me/inbox");
  return (
    <Link
      href="/me/inbox"
      aria-label={unread ? `Inbox, ${unread} unread` : "Inbox"}
      aria-current={active ? "page" : undefined}
      className={cn("relative grid size-[44px] flex-none place-items-center rounded-full transition-colors hover:bg-field", active && "bg-tint text-brand", className)}
    >
      <Bell className="size-[22px]" strokeWidth={1.8} aria-hidden />
      {unread > 0 && <UnreadBadge n={unread} className="absolute right-0.5 top-0.5" />}
    </Link>
  );
}

export function UnreadBadge({ n, className }: { n: number; className?: string }) {
  return (
    <span aria-hidden className={cn("grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[11px] font-semibold leading-none text-surface", className)}>
      {unreadLabel(n)}
    </span>
  );
}
