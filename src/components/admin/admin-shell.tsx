"use client";

import Link from "next/link";
import { usePagePath } from "@/lib/use-page-path";
import { useState } from "react";
import { m } from "motion/react";
import { BookOpenCheck, ExternalLink, Menu } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn, SITE_NAME } from "@/lib/utils";

// Wireframes 21–22 order and labels.
const NAV: { href: string; label: string; badge?: "hosts" | "listings" | "reviews"; exact?: boolean }[] = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/hosts", label: "Host applications", badge: "hosts" },
  { href: "/admin/listings", label: "Listing moderation", badge: "listings" },
  { href: "/admin/templates", label: "Journey templates" },
  { href: "/admin/categories", label: "Categories & tags" },
  { href: "/admin/cities", label: "Cities & areas" },
  { href: "/admin/bookings", label: "Bookings & refunds" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/payouts", label: "Payouts & fees" },
  { href: "/admin/coupons", label: "Coupons" },
  { href: "/admin/discounts", label: "Discounts" },
  { href: "/admin/broadcasts", label: "Broadcasts" },
  { href: "/admin/homepage", label: "Homepage & banners" },
  { href: "/admin/guides", label: "City guides" },
  { href: "/admin/blog", label: "Blog" },
  { href: "/admin/events", label: "Event sync" },
  { href: "/admin/places", label: "Places" },
  { href: "/admin/claims", label: "Business claims" },
  { href: "/admin/imports", label: "Imports" },
  { href: "/admin/reviews", label: "Reviews & ratings", badge: "reviews" },
];

type Badges = { hosts: number; listings: number; reviews?: number };

function AdminNav({ badges, pathname, onNav }: { badges: Badges; pathname: string; onNav?: () => void }) {
  const active = (n: (typeof NAV)[number]) => (n.exact ? pathname === n.href : pathname.startsWith(n.href));
  return (
    <nav aria-label="Superadmin" className="flex flex-col gap-0.5">
      {NAV.map((n) => {
        const on = active(n);
        const count = n.badge ? badges[n.badge] ?? 0 : 0;
        return (
          <Link
            key={n.href}
            href={n.href}
            onClick={onNav}
            aria-current={on ? "page" : undefined}
            className={cn("relative flex h-10 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors", on ? "text-spark-ink" : "text-feature-muted hover:bg-white/6 hover:text-white")}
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
    </nav>
  );
}

export function AdminShell({ badges, userName, children }: { badges: Badges; userName: string; children: React.ReactNode }) {
  const pathname = usePagePath();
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
        </div>
      </Sheet>
    </div>
  );
}
