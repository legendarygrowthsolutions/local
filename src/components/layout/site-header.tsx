"use client";

import { EVENTS_SLUG, SHOWN_UNDER_EVENTS } from "@/lib/event-groups";
import Link from "next/link";
import { usePagePath } from "@/lib/use-page-path";
import { Search } from "lucide-react";
import { PlayfulLogo } from "@/components/ui/logo-playful";
import { ProfileMenu } from "./profile-menu";
import { InboxBell } from "@/components/inbox/inbox-bell";
import { CitySwitcher } from "@/components/city/city-switcher";
import { useMe } from "@/lib/api/hooks";
import { cn } from "@/lib/utils";

const NAV = [
  { slug: "events", label: "Events" },
  { slug: "sports", label: "Sports" },
];

/** Desktop top nav (≥ md, wireframe 18). Phones use the per-page top bar + bottom tabs. */
export function SiteHeader({ city, cityName, home, pickCity }: { city: string; cityName: string; /** Where the logo goes: "/" while one city is live. */ home: string; /** Show the city picker (more than one city is live). */ pickCity: boolean }) {
  const pathname = usePagePath();
  const { data: me } = useMe();
  return (
    <header className="sticky top-0 z-40 hidden border-b border-line bg-surface/95 backdrop-blur-md md:block">
      <div className="mx-auto flex h-[76px] max-w-[1280px] items-center gap-5 px-8">
        <PlayfulLogo href={home} className="h-9" />
        {pickCity && <CitySwitcher city={city} cityName={cityName} variant="outlined" />}
        <Link href={`/${city}/search`} className="flex h-[48px] min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-field px-3.5 text-sm text-muted transition-colors hover:bg-line">
          <Search className="size-[20px] flex-none" aria-hidden />
          <span className="truncate">Search events, venues, workshops</span>
        </Link>
        <nav aria-label="Categories" className="hidden items-center gap-[20px] lg:flex">
          {NAV.map((n) => {
            // Meetups and activities are part of the Events page (src/lib/event-groups.ts).
            const active = [n.slug, ...(n.slug === EVENTS_SLUG ? SHOWN_UNDER_EVENTS : [])].some((s) => pathname === `/${city}/${s}` || pathname.startsWith(`/${city}/${s}/`));
            return (
              <Link key={n.slug} href={`/${city}/${n.slug}`} aria-current={active ? "page" : undefined} className={cn("px-1 py-2.5 text-sm font-semibold transition-colors", active ? "text-brand" : "text-ink hover:text-brand")}>
                {n.label}
              </Link>
            );
          })}
        </nav>
        <Link href={me?.role === "host" ? "/host" : "/for-hosts"} className="flex-none rounded-xl border-[1.5px] border-ink px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-ink hover:text-surface">
          List your event
        </Link>
        {me ? (
          <div className="-mr-1 flex flex-none items-center gap-1.5">
            <InboxBell />
            <ProfileMenu name={me.name} avatar={me.avatar} />
          </div>
        ) : (
          <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="inline-flex h-[44px] flex-none items-center rounded-xl bg-ink px-4 text-sm font-semibold text-surface hover:bg-ink-2">
            Log in
          </Link>
        )}
      </div>
    </header>
  );
}
