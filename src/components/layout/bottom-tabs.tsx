"use client";

import Link from "next/link";
import { usePagePath } from "@/lib/use-page-path";
import { m } from "motion/react";
import { Compass, House, Ticket, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { useInboxUnread, useMe } from "@/lib/api/hooks";

export function BottomTabs({ city, home }: { city: string; /** "/" while one city is live, else the city's page. */ home: string }) {
  const pathname = usePagePath();
  const { data: me } = useMe();
  const { data: unread = 0 } = useInboxUnread(!!me);
  // Detail pages have their own sticky CTA bar.
  if (/^\/[^/]+\/(e|v)\//.test(pathname)) return null;
  const tabs = [
    { href: home, label: "Home", icon: House, match: (p: string) => p === `/${city}` || p === "/" },
    { href: `/${city}/search`, label: "Explore", icon: Compass, match: (p: string) => p.startsWith(`/${city}/`) && !p.includes("/e/") && !p.includes("/v/") },
    { href: "/me/bookings", label: "Bookings", icon: Ticket, match: (p: string) => p.startsWith("/me/bookings") },
    { href: "/me", label: "Profile", icon: UserRound, match: (p: string) => p === "/me" || p.startsWith("/me/saved") || p.startsWith("/me/inbox") },
  ];
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md md:hidden">
      <ul className="mx-auto flex max-w-lg items-stretch justify-around px-2 pt-1.5 pb-1.5">
        {tabs.map((t) => {
          const active = t.match(pathname);
          const Icon = t.icon;
          return (
            <li key={t.label} className="flex-1">
              <Link href={t.href} className="relative flex flex-col items-center gap-0.5 py-1" aria-current={active ? "page" : undefined}>
                <span className="relative grid h-8 w-14 place-items-center">
                  {active && <m.span layoutId="tab-pill" className="absolute inset-0 rounded-full bg-tint" />}
                  <Icon className={cn("relative size-[24px]", active ? "text-brand" : "text-muted")} strokeWidth={active ? 2.2 : 1.8} />
                  {t.href === "/me" && unread > 0 && <span className="absolute right-3 top-0.5 size-2.5 rounded-full border-2 border-surface bg-brand" aria-label={`${unread} unread in your inbox`} />}
                </span>
                <span className={cn("text-[11px] font-semibold", active ? "text-brand-ink" : "text-muted")}>{t.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
