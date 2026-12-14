"use client";

import Link from "next/link";
import { usePagePath } from "@/lib/use-page-path";
import { Bell, ChevronRight, Heart, Inbox, Store, Ticket, UserRound } from "lucide-react";
import { UnreadBadge } from "@/components/inbox/inbox-bell";
import { useInboxUnread } from "@/lib/api/hooks";
import { Avatar } from "@/components/ui/avatar";
import { LogoutButton } from "@/components/auth/logout-button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/me", label: "Profile", icon: UserRound, exact: true },
  { href: "/me/bookings", label: "Bookings", icon: Ticket },
  { href: "/me/inbox", label: "Inbox", icon: Inbox },
  { href: "/me/saved", label: "Saved", icon: Heart },
  { href: "/me/notifications", label: "Notification settings", icon: Bell },
];

/**
 * Account area. Phones keep single-column pages (bottom tabs handle navigation);
 * from 1024 px a sticky sidebar holds identity + sections and pages fill the content column.
 */
export function AccountShell({ user, host, children }: { user: { name: string; phone: string; avatar?: string | null }; host: { href: string; label: string }; children: React.ReactNode }) {
  const pathname = usePagePath();
  const { data: unread = 0 } = useInboxUnread(true);
  return (
    <div className="mx-auto max-w-[1240px] lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:pt-10">
      <aside className="hidden lg:sticky lg:top-24 lg:flex lg:flex-col lg:gap-4 lg:self-start">
        <div className="flex items-center gap-3 rounded-[20px] border border-line bg-surface p-4">
          <Avatar name={user.name} src={user.avatar} className="size-12 text-base" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{user.name}</p>
            <p className="text-xs text-muted">
              +91 {user.phone.slice(0, 5)} {user.phone.slice(5)}
            </p>
          </div>
          <Link href="/me/edit" className="text-sm font-semibold text-brand">
            Edit
          </Link>
        </div>
        <nav aria-label="Account" className="flex flex-col gap-0.5 rounded-[20px] border border-line bg-surface p-2">
          {NAV.map((n) => {
            const active = n.exact ? pathname === n.href : pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={cn("flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition-colors", active ? "bg-tint text-brand-ink" : "text-ink hover:bg-field")}
              >
                <n.icon className={cn("size-[20px]", active ? "text-brand" : "text-muted")} />
                {n.label}
                {n.href === "/me/inbox" && unread > 0 && <UnreadBadge n={unread} className="ml-auto" />}
              </Link>
            );
          })}
        </nav>
        <Link href={host.href} className="flex items-center gap-3 rounded-[20px] bg-feature p-4 text-white">
          <Store className="size-[20px] text-spark" />
          <span className="flex-1 text-sm font-semibold">{host.label}</span>
          <ChevronRight className="size-4 text-feature-muted" />
        </Link>
        <div className="overflow-hidden rounded-[20px] border border-line bg-surface">
          <LogoutButton />
        </div>
      </aside>
      <div className="min-w-0">
        {children}
        {/* Phones have no site header, so the profile page carries the theme switch (the header has it from md up). */}
        {pathname === "/me" && (
          <div className="mx-auto mt-[20px] max-w-2xl px-5 md:hidden">
            <div className="overflow-hidden rounded-[20px] border border-line bg-surface">
              <ThemeToggle withLabel className="h-[56px] w-full justify-start rounded-none px-4 text-[15px] font-medium" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
