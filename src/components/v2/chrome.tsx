"use client";

import Link from "next/link";
import { useState } from "react";
import { m } from "motion/react";
import { ArrowRight, ArrowUpRight, Search } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ProfileMenu } from "@/components/layout/profile-menu";
import { InboxBell } from "@/components/inbox/inbox-bell";
import { useMe } from "@/lib/api/hooks";
import { DEFAULT_DESIGN } from "@/lib/design";
import { usePagePath } from "@/lib/use-page-path";
import { EVENTS_SLUG, SHOWN_UNDER_EVENTS } from "@/lib/event-groups";
import { cn, SITE_NAME } from "@/lib/utils";
import s from "./v2.module.css";

type NavCat = { id: string; slug: string; name: string };

/** The line in the bar above the header. `{city}` becomes the city's name; `path` is added to the city's address. */
const ANNOUNCEMENT = { text: "Now live in {city}: gigs, comedy, workshops and courts in one place.", cta: "See this weekend", path: "/this-weekend" };

/**
 * v2 site header, with the announcement bar above it. On phones both show only on the home page: other pages
 * draw their own phone top bar (back button, title) and the bottom tabs, as in the classic design.
 */
export function HeaderV2({ city, cityName, home, pickCity, categories }: { city: string; cityName: string; home: string; pickCity: boolean; categories: NavCat[] }) {
  const path = usePagePath();
  const { data: me } = useMe();
  const [hover, setHover] = useState<string | null>(null);
  const onHome = path === home || path === `/${city}`;
  // Two doors only: events and sports. Everything else is a tap away from those or from search.
  const nav = categories.filter((c) => c.slug === EVENTS_SLUG || c.slug === "sports");
  return (
    <>
      {/* One line that scrolls away with the page; the header below it is the part that sticks. */}
      <Link
        href={`/${city}${ANNOUNCEMENT.path}`}
        className={cn(s.root, "group flex h-9 items-center justify-center gap-2 bg-(--v2-ink) px-4 text-[13px] font-medium text-(--v2-page)", !onHome && "max-md:hidden")}
      >
        <span className="size-1.5 flex-none rounded-full bg-tangerine" aria-hidden />
        <span className="truncate">{ANNOUNCEMENT.text.replace("{city}", cityName)}</span>
        <span className="flex flex-none items-center gap-1 font-semibold text-tangerine">
          {ANNOUNCEMENT.cta} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </span>
      </Link>
      {/* A floating pill: the bar hangs off the top edge with the page scrolling behind it. Only the pill takes clicks. */}
      <header className={cn(s.root, "pointer-events-none sticky top-0 z-40 px-3 py-3 text-(--v2-ink) md:px-8", !onHome && "max-md:hidden")}>
        <div className="pointer-events-auto mx-auto flex h-14 max-w-[1280px] items-center gap-1 rounded-full border-2 border-(--v2-edge) bg-(--v2-panel) pl-5 pr-2 shadow-[4px_4px_0_var(--v2-card-shadow)]">
          <Logo href={home} className="h-[26px]" />
          <Link
            href={pickCity ? "/city" : home}
            className="ml-2 hidden items-center gap-1.5 rounded-full border border-(--v2-line-strong) px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-(--v2-ink)/10 sm:inline-flex"
          >
            <span className="relative flex size-2">
              <span className={cn(s.ping, "absolute inline-flex size-full rounded-full bg-tangerine")} />
              <span className="relative inline-flex size-2 rounded-full bg-tangerine" />
            </span>
            {cityName}
          </Link>
          <nav aria-label="Categories" className="ml-auto hidden items-center gap-1 md:flex" onMouseLeave={() => setHover(null)}>
            {nav.map((c) => {
              const slugs = [c.slug, ...(c.slug === EVENTS_SLUG ? SHOWN_UNDER_EVENTS : [])];
              const active = slugs.some((x) => path === `/${city}/${x}` || path.startsWith(`/${city}/${x}/`));
              const lit = hover ? hover === c.id : active;
              return (
                <Link
                  key={c.id}
                  href={`/${city}/${c.slug}`}
                  aria-current={active ? "page" : undefined}
                  onMouseEnter={() => setHover(c.id)}
                  className={cn("relative whitespace-nowrap rounded-full px-3.5 py-1.5 text-[15px] font-medium transition-colors", lit && "text-(--v2-page)")}
                >
                  {lit && <m.span layoutId="v2-nav-pill" className="absolute inset-0 rounded-full bg-(--v2-ink)" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                  <span className="relative">{c.name}</span>
                </Link>
              );
            })}
          </nav>
          <Link href={`/${city}/search`} aria-label="Search" className="ml-auto grid size-10 flex-none place-items-center rounded-full transition-colors hover:bg-(--v2-ink)/10 md:ml-0">
            <Search className="size-5" />
          </Link>
          {me ? (
            <div className="flex items-center gap-1">
              <InboxBell />
              <ProfileMenu name={me.name} avatar={me.avatar} />
            </div>
          ) : (
            <Link href={`/login?next=${encodeURIComponent(path)}`} className="whitespace-nowrap rounded-full px-3.5 py-1.5 text-[15px] font-medium transition-colors hover:bg-(--v2-ink)/10">
              Log in
            </Link>
          )}
          <Link
            href="/for-hosts"
            className="group ml-1 flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-plum bg-tangerine px-4 text-[15px] font-semibold text-plum transition-colors hover:bg-[#ff8a33]"
          >
            <span className="max-sm:hidden">List your event</span>
            <span className="sm:hidden">Host</span>
            <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </Link>
        </div>
      </header>
    </>
  );
}

/** v2 site footer: a search panel, three groups of links, and a bottom bar with the credit and theme switch. */
export function FooterV2({ city, cityName, home, categories }: { city: string; cityName: string; home: string; categories: { id: string; slug: string; name: string }[] }) {
  const groups = [
    { title: "Browse", wide: true, links: categories.map((c) => ({ href: `/${city}/${c.slug}`, label: c.name })) },
    {
      title: "When",
      links: [
        { href: `/${city}/today`, label: "Today" },
        { href: `/${city}/tomorrow`, label: "Tomorrow" },
        { href: `/${city}/this-weekend`, label: "This weekend" },
        { href: `/${city}/this-week`, label: "This week" },
      ],
    },
    {
      title: SITE_NAME,
      links: [
        { href: "/for-hosts", label: "For hosts" },
        { href: "/blog", label: "Blog" },
        { href: "/mr-stubb", label: "Meet Mr Stubb" },
        { href: "/contact", label: "Contact" },
        { href: "/legal", label: "Help and policies" },
        { href: "/legal/terms", label: "Terms" },
        { href: "/legal/privacy", label: "Privacy" },
        { href: "/legal/refunds", label: "Refunds" },
      ],
    },
  ];
  const LINK = "w-fit text-[15px] transition-colors hover:text-(--v2-accent)";
  return (
    <footer className={cn(s.root, "border-t border-(--v2-line) bg-(--v2-page) text-(--v2-ink)")}>
      <div className="mx-auto flex max-w-[1280px] flex-col gap-10 px-4 pb-8 pt-12 md:px-8 md:pt-16">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          {/* The last nudge, as a sticker panel. */}
          <div className="flex flex-col gap-6 rounded-[28px] border-2 border-(--v2-edge) bg-(--v2-band) p-6 text-plum shadow-[6px_6px_0_var(--v2-card-shadow)] md:p-8">
            <p className="text-[30px] font-medium leading-[1.1] tracking-tight md:text-[38px]">Find something to do in {cityName} tonight.</p>
            <form action={`/${city}/search`} className="flex gap-2">
              <label className="flex h-13 min-w-0 flex-1 items-center gap-2 rounded-xl border-2 border-plum bg-cream px-4">
                <Search className="size-5 flex-none" aria-hidden />
                <input name="q" placeholder="Comedy, pickleball, pottery…" aria-label="Search" className="min-w-0 flex-1 bg-transparent text-[16px] text-plum outline-none placeholder:text-plum/60" />
              </label>
              <button type="submit" aria-label="Search" className="group grid h-13 w-14 flex-none place-items-center rounded-xl border-2 border-plum bg-tangerine text-plum shadow-[3px_3px_0_var(--color-plum)] transition-[transform,box-shadow] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none">
                <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" />
              </button>
            </form>
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
            {groups.map((g) => (
              <nav key={g.title} aria-label={g.title} className={cn("flex flex-col gap-4", g.wide && "col-span-2")}>
                <p className="text-[13px] font-semibold text-(--v2-muted)">{g.title}</p>
                <div className={cn("grid gap-x-6 gap-y-3", g.wide && "grid-cols-2")}>
                  {g.links.map((l) => (
                    <Link key={l.href} href={l.href} className={LINK}>
                      {l.label}
                    </Link>
                  ))}
                </div>
              </nav>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-(--v2-line) pt-6 text-sm text-(--v2-muted)">
          <Logo href={home} className="h-[26px]" />
          <span>
            © {new Date().getFullYear()} {SITE_NAME}
          </span>
          <a
            href="https://legendarygrowthsolutions.com"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Let's make it a legendary event (Legendary Growth Solutions, opens in a new tab)"
            className="group inline-flex items-center gap-1 underline-offset-4 transition-colors hover:text-(--v2-ink) hover:underline"
          >
            Let&apos;s make it a legendary event
            <ArrowUpRight aria-hidden className="size-3.5 transition-transform group-hover:-translate-y-px group-hover:translate-x-px" />
          </a>
          <div className="flex items-center gap-4 md:ml-auto">
            {DEFAULT_DESIGN !== "v2" && (
              // Leaving the preview: the proxy drops the preview cookie when it sees ?design=classic.
              <a href={`${home}?design=classic`} className="underline-offset-4 transition-colors hover:text-(--v2-ink) hover:underline">
                Back to the classic site
              </a>
            )}
            {/* The header has no theme switch (signed-in people have it in the profile menu), so everyone gets one here. */}
            <ThemeToggle withLabel className="h-9 border border-(--v2-line-strong) px-3 text-(--v2-ink) hover:bg-(--v2-ink)/10" />
          </div>
        </div>
      </div>
    </footer>
  );
}
