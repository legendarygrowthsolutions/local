"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { m } from "motion/react";
import { BookOpenCheck, ExternalLink, Menu } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn, SITE_NAME } from "@/lib/utils";

type NavItem = { href: string; label: string; badge?: "hosts" | "listings" | "reviews"; exact?: boolean; hint?: string };

// Grouped so the list scans in sections, like the host console's "Account" group.
const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ href: "/admin", label: "Overview", exact: true }] },
  {
    label: "Approvals",
    items: [
      { href: "/admin/hosts", label: "Host applications", badge: "hosts" },
      { href: "/admin/listings", label: "Listing moderation", badge: "listings" },
      { href: "/admin/claims", label: "Business claims" },
      { href: "/admin/reviews", label: "Reviews & ratings", badge: "reviews" },
    ],
  },
  {
    label: "Sales",
    items: [
      { href: "/admin/bookings", label: "Bookings & refunds" },
      { href: "/admin/payouts", label: "Payouts & fees" },
      { href: "/admin/coupons", label: "Coupons", hint: "Codes guests type at checkout" },
      { href: "/admin/discounts", label: "Discounts", hint: "Applied on their own, no code needed" },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/admin/users", label: "Users" },
      { href: "/admin/broadcasts", label: "Broadcasts" },
    ],
  },
  {
    label: "Content",
    items: [
      { href: "/admin/homepage", label: "Homepage & banners" },
      { href: "/admin/guides", label: "City guides" },
      { href: "/admin/blog", label: "Blog" },
      { href: "/admin/places", label: "Places" },
    ],
  },
  {
    label: "Data",
    items: [
      { href: "/admin/events", label: "Event sync" },
      { href: "/admin/imports", label: "Imports" },
    ],
  },
  {
    label: "Setup",
    items: [
      { href: "/admin/templates", label: "Journey templates" },
      { href: "/admin/categories", label: "Categories & tags" },
      { href: "/admin/cities", label: "Cities & areas" },
    ],
  },
];

type Badges = { hosts: number; listings: number; reviews?: number };

function AdminNav({ badges, pathname, onNav }: { badges: Badges; pathname: string; onNav?: () => void }) {
  const active = (n: NavItem) => (n.exact ? pathname === n.href : pathname.startsWith(n.href));
  return (
    <nav aria-label="Superadmin" className="flex flex-col gap-0.5">
      {NAV.map((g, gi) => (
        <div key={g.label ?? gi} role={g.label ? "group" : undefined} aria-label={g.label} className="flex flex-col gap-0.5">
          {g.label && <p className="px-3 pt-4 pb-1 text-[11px] font-medium text-feature-muted">{g.label}</p>}
          {g.items.map((n) => {
            const on = active(n);
            const count = n.badge ? badges[n.badge] ?? 0 : 0;
            return (
              <Link
                key={n.href}
                href={n.href}
                onClick={onNav}
                title={n.hint}
                aria-current={on ? "page" : undefined}
                className={cn("relative flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors", on ? "text-spark-ink" : "text-feature-muted hover:bg-white/6 hover:text-white")}
              >
                {on && <m.span layoutId="admin-nav" className="absolute inset-0 rounded-lg bg-spark" />}
                <span className="relative flex-1">{n.label}</span>
                {count > 0 && (
                  <span className={cn("relative rounded-full px-2 py-0.5 text-[11px] font-semibold", n.badge === "hosts" ? "bg-cream text-plum" : on ? "bg-plum/15 text-spark-ink" : "bg-white/12 text-white")}>
                    {count}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function AdminShell({ badges, userName, children }: { badges: Badges; userName: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-dvh bg-ground md:grid md:grid-cols-[250px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-0.5 overflow-y-auto bg-feature px-3.5 py-5 text-white md:flex">
        <Link href="/admin" className="flex px-3 pb-2 text-spark" aria-label={`${SITE_NAME} superadmin`}>
          <Wordmark label="" />
        </Link>
        <p className="px-3 pb-3.5 text-[11px] font-medium text-feature-muted">Superadmin</p>
        <AdminNav badges={badges} pathname={pathname} />
        <div className="mt-auto flex flex-col gap-2 pt-6">
          <Link href="/" className="flex items-center gap-2 px-3 text-sm text-feature-muted hover:text-white">
            <ExternalLink className="size-4" /> Open {SITE_NAME}
          </Link>
          <ThemeToggle withLabel className="h-10 justify-start px-3 font-medium text-feature-muted hover:bg-white/6 hover:text-white" />
          <p className="flex items-center gap-1.5 px-3 text-xs text-feature-muted">
            <BookOpenCheck className="size-3.5" /> {userName}
          </p>
        </div>
      </aside>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-ground/90 px-4 backdrop-blur-md md:hidden">
        <button type="button" onClick={() => setOpen(true)} className="-ml-2 grid size-10 place-items-center rounded-full hover:bg-field" aria-label="Menu">
          <Menu className="size-5" />
        </button>
        <Wordmark className="text-brand" />
        <span className="rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-semibold text-surface">Admin</span>
        <div className="-mr-2 ml-auto flex items-center gap-1">
          {badges.hosts + badges.listings > 0 && <span className="rounded-full bg-urgent px-2 py-0.5 text-xs font-semibold text-surface">{badges.hosts + badges.listings}</span>}
          <ThemeToggle />
        </div>
      </header>
      <main className="min-w-0 pb-16">{children}</main>
      <Sheet open={open} onOpenChange={setOpen} title="Superadmin" className="bg-feature text-white">
        <div className="pb-6">
          <AdminNav badges={badges} pathname={pathname} onNav={() => setOpen(false)} />
          <Link href="/" onClick={() => setOpen(false)} className="mt-4 flex h-9 items-center gap-2 px-3 text-sm text-feature-muted hover:text-white">
            <ExternalLink className="size-4" /> Open {SITE_NAME}
          </Link>
        </div>
      </Sheet>
    </div>
  );
}
