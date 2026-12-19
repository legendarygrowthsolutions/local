"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, animate, m, useInView, useMotionValue, useSpring, useTransform, type MotionValue } from "motion/react";
import { ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronRight, MapPin, Search, Star, Ticket } from "lucide-react";
import type { HomeRail, ListingCard as Card } from "@/contracts";
import { Cover } from "@/components/ui/cover";
import { CategoryIcon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { HeroCarousel } from "./hero-carousel";
import { ComicPanels, LoopTrack, Street, TagCloud, type Tag } from "./sections";
import s from "./v2.module.css";
import type { SpotlightProps } from "./home-data";
import { formatINR } from "@/lib/pricing";

type Cat = { id: string; slug: string; name: string; icon: string; count?: number };
type Sport = { id: string; name: string; icon: string; href: string; count: number; media: string[] };
type QuickFilter = { id: string; label: string; href: string; items: Card[] };

/* Palette: the site's plum / tangerine / cream, laid out the way a flat, high-contrast sticker UI works. */
const PAGE = "bg-(--v2-page) text-(--v2-ink)";
const PANEL = "rounded-[28px] border border-(--v2-line) bg-(--v2-panel)";
const STICKERS = ["bg-tangerine text-plum", "bg-cream text-plum", "bg-[#f4d06f] text-plum", "bg-[#f1dce6] text-plum"];
const ease = [0.22, 1, 0.36, 1] as const;

export function HomeV2(props: {
  city: { slug: string; name: string };
  categories: Cat[];
  quickFilters: QuickFilter[];
  rails: HomeRail[];
  carousel: { slides: Card[]; featured: boolean };
  lineup: { tonight: boolean; posters: Card[] };
  sports: Sport[];
  total: number;
  tags: Tag[];
  /** One event given a big section under the hero (lib/spotlight.ts); null for none. */
  spotlight?: SpotlightProps | null;
}) {
  const { city, categories } = props;
  return (
    <div className={cn(s.root, PAGE, "font-sans")}>
      <main className="flex flex-col gap-6 pb-10">
        <Hero city={city} categories={categories} carousel={props.carousel} />
        {props.spotlight && <Spotlight s={props.spotlight} />}
        <Ticker city={city} categories={categories} />
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 md:px-8">
          <Bento city={city} lineup={props.lineup} sports={props.sports} categories={categories} />
          {props.quickFilters.length > 0 && <Market city={city} filters={props.quickFilters} />}
          <LoopTrack />
          <Counter total={props.total} city={city} categories={categories} sports={props.sports} />
          <ComicPanels />
          {props.rails.map((r) => (
            <RailV2 key={r.id} rail={r} />
          ))}
        </div>
        <TagCloud tags={props.tags} city={city.name} />
        <div className="mx-auto w-full max-w-[1280px] px-4 md:px-8">
          <HostBand />
        </div>
        <Street />
      </main>
    </div>
  );
}

/* ───────────── Hero ───────────── */

const TOKENS: { x: string; y: string; size: number; r: number; depth: number; dur: number; delay: number; desktopOnly?: boolean }[] = [
  { x: "6%", y: "14%", size: 108, r: -18, depth: 26, dur: 7, delay: 0 },
  { x: "80%", y: "8%", size: 92, r: 16, depth: 18, dur: 8, delay: -2 },
  { x: "2%", y: "62%", size: 150, r: 10, depth: 34, dur: 9, delay: -4, desktopOnly: true },
  { x: "86%", y: "52%", size: 130, r: -12, depth: 30, dur: 7.5, delay: -1, desktopOnly: true },
  { x: "68%", y: "78%", size: 84, r: 22, depth: 14, dur: 6.5, delay: -3 },
  { x: "22%", y: "84%", size: 70, r: -24, depth: 12, dur: 8.5, delay: -5 },
];

/* With the carousel in the hero, a few tokens sit in the gaps round the two columns (desktop only). */
const SPLIT_TOKENS: typeof TOKENS = [
  { x: "47%", y: "1%", size: 64, r: 16, depth: 18, dur: 8, delay: -2, desktopOnly: true },
  { x: "-2%", y: "80%", size: 110, r: -14, depth: 26, dur: 7, delay: 0, desktopOnly: true },
  { x: "95%", y: "76%", size: 96, r: 20, depth: 22, dur: 9, delay: -4, desktopOnly: true },
];

function Token({ t, icon, mx, my }: { t: (typeof TOKENS)[number]; icon: string; mx: MotionValue<number>; my: MotionValue<number> }) {
  const x = useTransform(mx, (v) => v * t.depth);
  const y = useTransform(my, (v) => v * t.depth);
  return (
    <m.div aria-hidden className={cn("pointer-events-none absolute max-md:scale-[0.6]", t.desktopOnly && "max-md:hidden")} style={{ left: t.x, top: t.y, x, y }}>
      <m.div initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: 0.25 + t.depth / 100, type: "spring", stiffness: 260, damping: 16 }}>
        <div
          className={s.token}
          style={{ width: t.size, height: t.size, fontSize: t.size, ["--r" as string]: `${t.r}deg`, ["--dur" as string]: `${t.dur}s`, ["--delay" as string]: `${t.delay}s` }}
        >
          <span>
            <CategoryIcon name={icon} style={{ width: t.size * 0.46, height: t.size * 0.46 }} strokeWidth={2.4} />
          </span>
        </div>
      </m.div>
    </m.div>
  );
}

/**
 * The first screen. With something to show it is two columns that fit the window: headline and search on
 * the left, the carousel on the right (stacked on phones). With nothing on, the headline stands alone.
 */
function Hero({ city, categories, carousel }: { city: { slug: string; name: string }; categories: Cat[]; carousel: { slides: Card[]; featured: boolean } }) {
  const mx = useSpring(useMotionValue(0), { stiffness: 80, damping: 20 });
  const my = useSpring(useMotionValue(0), { stiffness: 80, damping: 20 });
  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };
  const icons = categories.length ? categories.map((c) => c.icon) : ["Ticket"];
  const words = ["From", "no", "plans", "to"];
  const split = carousel.slides.length > 0;

  return (
    <section
      onPointerMove={onMove}
      className={cn(
        "relative isolate overflow-hidden px-5",
        split ? "py-8 md:flex md:min-h-[calc(100svh-7.25rem)] md:items-center md:px-8 md:pb-6 md:pt-2" : "flex min-h-[78vh] items-center justify-center py-24",
      )}
    >
      {(split ? SPLIT_TOKENS : TOKENS).map((t, i) => (
        <Token key={i} t={t} icon={icons[i % icons.length]} mx={mx} my={my} />
      ))}
      <div className={cn("relative z-10", split ? "mx-auto grid w-full max-w-[1280px] items-center gap-8 md:grid-cols-2 md:gap-9 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14" : "contents")}>
        <div className={cn("flex flex-col", split ? "items-start text-left" : "relative z-10 max-w-4xl items-center text-center")}>
          <h1 className={cn("font-medium tracking-[-0.04em]", split ? "text-[clamp(44px,min(6.4vw,12.5svh),92px)]" : "text-[clamp(48px,9vw,120px)]", "leading-[0.95]")}>
            {words.map((w, i) => (
              <m.span key={w} className="mr-[0.22em] inline-block" initial={{ y: "0.6em", opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.06 * i, duration: 0.6, ease }}>
                {w}
              </m.span>
            ))}
            <m.span className="relative inline-block whitespace-nowrap text-tangerine" initial={{ y: "0.6em", opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.28, duration: 0.6, ease }}>
              in tonite
              <svg aria-hidden viewBox="0 0 300 24" className="absolute -bottom-[0.12em] left-0 h-[0.22em] w-full overflow-visible" preserveAspectRatio="none">
                <m.path
                  d="M4 16 C 60 4, 140 4, 200 12 S 280 20, 296 8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="7"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: 0.8, duration: 0.7, ease: "easeInOut" }}
                />
              </svg>
            </m.span>
          </h1>
          <m.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45, duration: 0.6, ease }}
            className={cn("max-w-xl text-(--v2-muted)", split ? "mt-[clamp(16px,3svh,28px)] text-base md:text-lg" : "mt-7 text-lg md:text-xl")}
          >
            Gigs, comedy, workshops, meetups and courts in {city.name}. Pick something, book it, and go. It&apos;s that easy.
          </m.p>
          <m.form
            action={`/${city.slug}/search`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.55, duration: 0.6, ease }}
            className={cn("flex w-full max-w-xl flex-col gap-3 sm:flex-row", split ? "mt-[clamp(18px,3.5svh,36px)]" : "mt-9")}
          >
            <Link href={`/${city.slug}/whats-on`} className={cn(BTN, "bg-tangerine text-plum")}>
              See what&apos;s on
            </Link>
            <label className="group flex h-14 flex-1 items-center gap-2 rounded-xl border border-(--v2-line-strong) bg-(--v2-panel) px-4 transition-[border-color,box-shadow] focus-within:border-(--v2-ink) focus-within:shadow-[4px_4px_0_var(--v2-shadow)]">
              <input name="q" placeholder="Search events, venues…" className="min-w-0 flex-1 bg-transparent text-[16px] text-(--v2-ink) outline-none placeholder:text-(--v2-muted)" />
              <button type="submit" aria-label="Search" className="grid size-9 place-items-center rounded-lg transition-colors hover:bg-(--v2-ink)/10">
                <Search className="size-5 transition-transform group-focus-within:scale-110" />
              </button>
            </label>
          </m.form>
        </div>
        {split && (
          <m.div initial={{ opacity: 0, y: 24, rotate: 1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: 0.35, duration: 0.7, ease }} className="min-w-0">
            <HeroCarousel {...carousel} />
          </m.div>
        )}
      </div>
    </section>
  );
}

/* ───────────── Spotlight ───────────── */

/** Hours since the epoch on the client (null on the server), for a countdown that doesn't break hydration. */
const hourNow = () => Math.floor(Date.now() / 3_600_000);
const noSubscribe = () => () => {};

/** "Starts in 4 days", "Starts tomorrow", "Starts today", "On now". Null until the browser knows the time. */
function useCountdown(startsAt: string, endsAt: string): string | null {
  const hour = useSyncExternalStore(noSubscribe, hourNow, () => null);
  if (hour === null) return null;
  const now = hour * 3_600_000;
  if (now >= new Date(startsAt).getTime()) return now < new Date(endsAt).getTime() ? "On now" : null;
  const ymd = (t: number) => new Date(t + 330 * 60000).toISOString().slice(0, 10); // IST calendar day
  const days = Math.round((new Date(ymd(new Date(startsAt).getTime())).getTime() - new Date(ymd(now)).getTime()) / 86_400_000);
  return days <= 0 ? "Starts today" : days === 1 ? "Starts tomorrow" : `Starts in ${days} days`;
}

/** The spotlight event: poster, a big headline, what's on as chips, and straight to booking. */
function Spotlight({ s: x }: { s: SpotlightProps }) {
  const countdown = useCountdown(x.startsAt, x.endsAt);
  return (
    <section aria-labelledby="spotlight-title" className="mx-auto w-full max-w-[1280px] px-4 md:px-8">
      <Reveal>
        <div className="relative overflow-clip rounded-[32px] border-2 border-(--v2-edge) bg-plum text-cream shadow-[8px_8px_0_var(--v2-btn-shadow)] md:rounded-[40px]">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-tangerine/25 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-32 left-1/3 size-80 rounded-full bg-[#f4d06f]/15 blur-3xl" />
          <div className="relative grid items-center gap-7 p-6 md:grid-cols-[minmax(0,300px)_1fr] md:gap-12 md:p-12">
            <Link href={x.href} aria-label={`${x.title}: see details`} className="mx-auto block w-full max-w-[200px] -rotate-3 transition-transform duration-300 hover:rotate-0 md:max-w-none">
              <Cover media={x.poster ? [x.poster] : []} tone={x.tone} icon={x.icon} alt={x.title} className="aspect-[3/4] rounded-2xl border-2 border-cream/80 shadow-[6px_6px_0_rgba(0,0,0,0.35)]" sizes="(min-width: 768px) 300px, 260px" />
            </Link>
            <div className="flex min-w-0 flex-col items-start gap-4">
              <p className="inline-flex items-center gap-2 rounded-full bg-tangerine px-3.5 py-1.5 text-sm font-semibold text-plum">
                <Star className="size-4 fill-current" aria-hidden /> {x.eyebrow}
              </p>
              <h2 id="spotlight-title" className="font-display text-[clamp(44px,7vw,88px)] font-medium leading-[0.95] tracking-[-0.03em]">
                {x.title}
              </h2>
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[15px] text-cream/85">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="size-4" aria-hidden /> {x.dates}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-4" aria-hidden /> {x.venue}
                </span>
                {countdown && <span className="rounded-full border border-tangerine/70 px-2.5 py-0.5 text-sm font-semibold text-tangerine">{countdown}</span>}
              </p>
              <p className="max-w-2xl text-lg leading-snug text-cream md:text-xl">{x.tagline}</p>
              <ul className="flex flex-wrap gap-2" aria-label="What's on">
                {x.highlights.map((h) => (
                  <li key={h} className="rounded-full border border-cream/25 bg-cream/10 px-3 py-1.5 text-sm font-medium">
                    {h}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap items-center gap-4">
                <Link href={x.bookHref} className={cn(BTN, "border-cream bg-tangerine text-plum")}>
                  <Ticket className="size-5" aria-hidden /> Book tickets{x.priceFrom ? ` · from ${formatINR(x.priceFrom)}` : ""}
                </Link>
                <Link href={x.href} className="inline-flex items-center gap-1 text-[15px] font-semibold text-cream underline-offset-4 hover:underline">
                  See what&apos;s on <ArrowRight className="size-4" aria-hidden />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

/** Flat button that drops onto its hard shadow when pressed. */
const BTN =
  "inline-flex h-14 shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-xl px-6 text-[16px] font-semibold border-2 border-(--v2-edge) shadow-[4px_4px_0_var(--v2-btn-shadow)] transition-[transform,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_var(--v2-btn-shadow)] active:translate-x-1 active:translate-y-1 active:shadow-none";

/* ───────────── Ticker ───────────── */

function Ticker({ city, categories }: { city: { slug: string }; categories: Cat[] }) {
  if (!categories.length) return null;
  const row = [...categories, ...categories, ...categories];
  return (
    <div className={cn(s.marqueeWrap, "overflow-hidden border-y border-(--v2-line) bg-tangerine py-3 text-plum")}>
      <div className={s.marquee}>
        {[0, 1].map((k) => (
          <div key={k} className="flex shrink-0 items-center" aria-hidden={k === 1}>
            {row.map((c, i) => (
              <Link key={`${k}-${i}`} href={`/${city.slug}/${c.slug}`} tabIndex={k === 1 ? -1 : undefined} className="group mx-5 flex items-center gap-2.5 text-xl font-semibold tracking-tight">
                <CategoryIcon name={c.icon} className="size-6 transition-transform duration-300 group-hover:rotate-[-18deg] group-hover:scale-125" strokeWidth={2.2} />
                {c.name}
                <Star className="ml-5 size-4 fill-current opacity-60" aria-hidden />
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────── Bento ───────────── */

function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <m.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.6, ease, delay }}>
      {children}
    </m.div>
  );
}

const PERKS = [
  { title: "All in one place", body: "Gigs, comedy, workshops and meetups." },
  { title: "Courts by the hour", body: "Book a turf or court and just show up." },
  { title: "QR tickets", body: "Pay online and walk straight in." },
];

function Bento({ city, lineup, sports, categories }: { city: { slug: string; name: string }; lineup: { tonight: boolean; posters: Card[] }; sports: Sport[]; categories: Cat[] }) {
  return (
    <section className="grid gap-6 pt-6 md:grid-cols-5">
      <Reveal className={cn(PANEL, "flex flex-col gap-7 p-7 md:col-span-2 md:p-9")}>
        <h2 className="text-[34px] font-medium leading-tight tracking-tight md:text-[40px]">Plans for everyone</h2>
        <ul className="flex flex-col gap-4">
          {PERKS.map((t, i) => (
            <m.li
              key={t.title}
              initial={{ opacity: 0, x: -12 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.15 + i * 0.1, duration: 0.5, ease }}
              className="flex items-start gap-3.5"
            >
              <m.span
                initial={{ scale: 0, rotate: -45 }}
                whileInView={{ scale: 1, rotate: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.25 + i * 0.1, type: "spring", stiffness: 420, damping: 14 }}
                className="mt-0.5 grid size-7 flex-none place-items-center rounded-full border-2 border-(--v2-edge) bg-tangerine text-plum"
              >
                <Check className="size-4" strokeWidth={3.2} />
              </m.span>
              <span className="flex flex-col">
                <span className="text-[17px] font-semibold leading-snug">{t.title}</span>
                <span className="text-[15px] text-(--v2-muted)">{t.body}</span>
              </span>
            </m.li>
          ))}
        </ul>
        <div className="mt-auto grid grid-cols-2 gap-3">
          {categories.slice(0, 4).map((c, i) => (
            <m.div
              key={c.id}
              initial={{ opacity: 0, y: 14, rotate: i % 2 ? 3 : -3 }}
              whileInView={{ opacity: 1, y: 0, rotate: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.3 + i * 0.07, type: "spring", stiffness: 300, damping: 20 }}
            >
              <Link
                href={`/${city.slug}/${c.slug}`}
                className={cn(
                  STICKERS[i % STICKERS.length],
                  "group relative flex h-full flex-col gap-3 rounded-2xl border-2 border-(--v2-edge) p-3.5 shadow-[3px_3px_0_var(--v2-edge)] transition-[transform,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_var(--v2-edge)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none",
                )}
              >
                <span className="flex items-center justify-between">
                  <CategoryIcon name={c.icon} className="size-6 transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-110" strokeWidth={2.2} />
                  <ArrowUpRight className="size-4 opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
                </span>
                <span className="flex flex-col leading-tight">
                  <span className="text-[15px] font-bold">{c.name}</span>
                  {c.count ? <span className="text-xs font-semibold opacity-70">{c.count} listed</span> : null}
                </span>
              </Link>
            </m.div>
          ))}
        </div>
      </Reveal>

      <Reveal delay={0.08} className={cn(PANEL, "relative overflow-hidden p-7 md:col-span-3 md:p-9")}>
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-[34px] font-medium leading-tight tracking-tight md:text-[40px]">{lineup.tonight ? "Tonight\u2019s lineup" : "Coming up"}</h2>
          <Link href={`/${city.slug}/${lineup.tonight ? "today" : "whats-on"}`} className="group mt-2 inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-(--v2-accent)">
            {lineup.tonight ? "All of today" : "See what\u2019s on"} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
        <PosterFan posters={lineup.posters} />
      </Reveal>

      {sports.length > 0 && (
        <Reveal className={cn(PANEL, "flex flex-col gap-7 p-7 md:col-span-5 md:flex-row md:items-center md:gap-10 md:p-9")}>
          <div className="flex flex-col gap-3 md:w-[30%] md:flex-none">
            <span className={cn(STICKERS[2], "grid size-14 place-items-center rounded-2xl border-2 border-(--v2-edge) shadow-[4px_4px_0_var(--v2-btn-shadow)]")}>
              <CategoryIcon name="Volleyball" className="size-7" strokeWidth={2.2} />
            </span>
            <h2 className="text-[34px] font-medium leading-tight tracking-tight md:text-[40px]">Get a game in</h2>
            <p className="text-(--v2-muted)">Pick a sport, book a court by the hour, and just show up.</p>
            <Link href={`/${city.slug}/sports`} className="group mt-1 inline-flex items-center gap-1 self-start text-sm font-semibold text-(--v2-accent)">
              All sports <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
          <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-3">
            {sports.map((sp, i) => (
              <m.div
                key={sp.id}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 + i * 0.06, duration: 0.5, ease }}
              >
                <Link
                  href={sp.href}
                  className="group relative flex aspect-[4/3] flex-col justify-end overflow-hidden rounded-2xl border-2 border-(--v2-edge) shadow-[3px_3px_0_var(--v2-edge)] transition-[transform,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_var(--v2-shadow)]"
                >
                  {sp.media[0] ? (
                    <Cover media={sp.media} tone={i % 4} icon={sp.icon} alt="" sizes="(max-width: 640px) 50vw, 260px" className="absolute inset-0 size-full transition-transform duration-500 group-hover:scale-110" />
                  ) : (
                    <span className={cn(STICKERS[i % STICKERS.length], "absolute inset-0 grid place-items-center")}>
                      <CategoryIcon name={sp.icon} className="size-12 opacity-40" strokeWidth={1.8} />
                    </span>
                  )}
                  <span className="absolute inset-0 bg-gradient-to-t from-[#1f0318]/85 via-[#1f0318]/20 to-transparent" />
                  <span className="relative flex items-end justify-between gap-2 p-3 text-cream">
                    <span className="flex flex-col leading-tight">
                      <span className="text-[16px] font-bold">{sp.name}</span>
                      <span className="text-xs font-semibold opacity-80">
                        {sp.count} {sp.count === 1 ? "place" : "places"}
                      </span>
                    </span>
                    <span className="grid size-8 flex-none place-items-center rounded-full bg-tangerine text-plum transition-transform duration-300 group-hover:rotate-45">
                      <ArrowUpRight className="size-4" strokeWidth={2.6} />
                    </span>
                  </span>
                </Link>
              </m.div>
            ))}
          </div>
        </Reveal>
      )}
    </section>
  );
}

/** True below 640px. Server render assumes a wide screen. */
function useNarrow() {
  return useSyncExternalStore(
    (fn) => {
      const q = matchMedia("(max-width: 639px)");
      q.addEventListener("change", fn);
      return () => q.removeEventListener("change", fn);
    },
    () => matchMedia("(max-width: 639px)").matches,
    () => false,
  );
}

/** Posters stacked in a fan; the fan opens on hover and the hovered poster lifts. */
function PosterFan({ posters }: { posters: Card[] }) {
  const [open, setOpen] = useState(false);
  const narrow = useNarrow();
  const spread = narrow ? (open ? 44 : 34) : open ? 120 : 64;
  if (!posters.length) return <p className="mt-6 text-(--v2-muted)">Nothing on tonight yet. Check back soon.</p>;
  const n = posters.length;
  return (
    <div className="relative mt-8 flex h-[300px] items-end justify-center md:h-[340px]" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      {posters.map((p, i) => {
        const mid = i - (n - 1) / 2;
        return (
          <m.div
            key={p.id}
            className="absolute bottom-0 origin-bottom"
            style={{ zIndex: 10 - Math.abs(Math.round(mid)) }}
            initial={{ rotate: 0, x: 0, y: 40, opacity: 0 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            animate={{ rotate: mid * (open ? 9 : 6), x: mid * spread }}
            whileHover={{ y: -22, scale: 1.04, zIndex: 20 }}
            transition={{ type: "spring", stiffness: 260, damping: 22 }}
          >
            <Link href={p.href} className="block w-[150px] overflow-hidden rounded-2xl border-2 border-(--v2-edge) bg-cream text-plum shadow-[6px_6px_0_var(--v2-card-shadow)] md:w-[180px]">
              <Cover media={p.media} tone={p.tone} icon={p.icon} alt={p.title} sizes="180px" className="aspect-[4/5] w-full" />
              <div className="px-3 py-2">
                <p className="truncate text-sm font-semibold">{p.title}</p>
                <p className="truncate text-xs opacity-70">{p.whenLabel}</p>
              </div>
            </Link>
          </m.div>
        );
      })}
    </div>
  );
}

/* ───────────── Market (tabs + grid) ───────────── */

function Market({ city, filters }: { city: { slug: string; name: string }; filters: QuickFilter[] }) {
  const [active, setActive] = useState(filters[0].id);
  const f = filters.find((x) => x.id === active) ?? filters[0];
  return (
    <section className="flex flex-col gap-6 pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-[34px] font-medium leading-tight tracking-tight md:text-[48px]">On in {city.name}</h2>
        <div role="tablist" className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-full border border-(--v2-line) p-1">
          {filters.map((q) => (
            <button
              key={q.id}
              role="tab"
              aria-selected={q.id === active}
              onClick={() => setActive(q.id)}
              className={cn("relative shrink-0 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-semibold transition-colors", q.id === active ? "text-(--v2-page)" : "text-(--v2-muted) hover:text-(--v2-ink)")}
            >
              {q.id === active && <m.span layoutId="market-tab" className="absolute inset-0 rounded-full bg-(--v2-ink)" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
              <span className="relative">{q.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
        <AnimatePresence mode="popLayout" initial={false}>
          {f.items.slice(0, 8).map((c, i) => (
            <m.div
              key={`${f.id}-${c.id}`}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.35, ease, delay: i * 0.03 }}
            >
              <ProductCard card={c} />
            </m.div>
          ))}
        </AnimatePresence>
      </div>
      <Link href={f.href} className="group inline-flex items-center gap-1.5 self-start text-[15px] font-semibold text-(--v2-accent)">
        See all {f.label.toLowerCase()} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
      </Link>
    </section>
  );
}

/** Bordered card with a flat offset shadow on hover and a paper price tag. */
function ProductCard({ card, className }: { card: Card; className?: string }) {
  const label = card.subcategoryLabel ?? card.categoryLabel;
  const free = card.priceFrom === null;
  return (
    <Link
      href={card.href}
      className={cn(
        "group flex h-full flex-col overflow-hidden rounded-2xl border border-(--v2-line-strong) bg-(--v2-panel) transition-[transform,box-shadow,border-color] duration-200 hover:-translate-x-1 hover:-translate-y-1 hover:border-(--v2-ink) hover:shadow-[6px_6px_0_var(--v2-shadow)] active:translate-x-0 active:translate-y-0 active:shadow-none",
        className,
      )}
    >
      <div className="relative overflow-hidden border-b border-(--v2-line-strong)">
        <Cover media={card.media} tone={card.tone} icon={card.icon} alt="" sizes="(max-width: 768px) 50vw, 300px" className={cn("w-full transition-transform duration-500 group-hover:scale-[1.05]", card.kind === "venue" ? "aspect-[4/3]" : "aspect-[4/5]")} />
        {card.badge && (
          <span className="absolute left-3 top-3 -rotate-6 rounded-lg border-2 border-(--v2-edge) bg-cream px-2 py-1 text-center text-[11px] font-bold leading-[1.1] text-plum shadow-[3px_3px_0_var(--v2-edge)] transition-transform duration-300 group-hover:rotate-3 group-hover:scale-110">
            {card.badge.top}
            <br />
            {card.badge.bottom}
          </span>
        )}
        {card.urgency && <span className="absolute right-3 top-3 rounded-full bg-(--v2-page) px-2.5 py-1 text-[11px] font-semibold text-(--v2-accent)">{card.urgency}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3.5">
        <p className="text-xs font-semibold text-(--v2-accent)">{label}</p>
        <h3 className="line-clamp-2 text-[16px] font-semibold leading-snug">{card.title}</h3>
        <p className="truncate text-sm text-(--v2-muted)">{card.kind === "venue" ? card.areaName : `${card.whenLabel}`}</p>
        {card.rating ? (
          <p className="flex items-center gap-1 text-sm">
            <Star className="size-3.5 fill-current" aria-hidden /> {card.rating.toFixed(1)}
            {card.ratingCount ? <span className="text-(--v2-muted)">({card.ratingCount})</span> : null}
          </p>
        ) : null}
      </div>
      <div className="border-t border-(--v2-line-strong) p-3.5">
        <span className={cn(s.tag, "inline-flex h-7 items-center pl-2.5 text-sm font-bold transition-transform duration-300 group-hover:-rotate-2", free ? "bg-[#86dba9] text-plum" : "bg-tangerine text-plum")}>
          {free ? "Free" : card.priceLabel.replace(" onwards", "+")}
        </span>
      </div>
    </Link>
  );
}

/* ───────────── Counter ───────────── */

/* Where the bubbles sit around the big number (desktop). */
const BUBBLE_SPOTS = [
  "left-[4%] top-[12%] -rotate-6",
  "left-[14%] top-[46%] rotate-3",
  "left-[6%] bottom-[10%] -rotate-3",
  "right-[5%] top-[10%] rotate-6",
  "right-[13%] top-[44%] -rotate-3",
  "right-[4%] bottom-[12%] rotate-2",
];

function Counter({ total, city, categories, sports }: { total: number; city: { name: string }; categories: Cat[]; sports: Sport[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-120px" });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const c = animate(0, total, { duration: 1.8, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [inView, total]);
  // Mix the biggest categories and sports so the bubbles say what the number is made of.
  const bubbles = [
    ...categories.filter((c) => c.count).map((c) => ({ key: c.id, label: c.name.toLowerCase(), count: c.count!, icon: c.icon })),
    ...sports.map((s) => ({ key: s.id, label: s.name.toLowerCase(), count: s.count, icon: s.icon })),
  ]
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
  return (
    <section ref={ref} className="relative flex flex-col items-center gap-4 overflow-hidden py-20 text-center md:min-h-[560px] md:justify-center">
      {bubbles.map((b, i) => (
        <m.span
          key={b.key}
          aria-hidden
          initial={{ opacity: 0, scale: 0.4 }}
          animate={inView ? { opacity: 1, scale: 1 } : undefined}
          transition={{ delay: 0.5 + i * 0.12, type: "spring", stiffness: 360, damping: 16 }}
          className={cn("absolute hidden md:block", BUBBLE_SPOTS[i])}
        >
          <span
            className={cn(
              s.bob,
              STICKERS[i % STICKERS.length],
              "inline-flex items-center gap-2 rounded-full border-2 border-(--v2-edge) px-4 py-2 text-[17px] font-semibold shadow-[3px_3px_0_var(--v2-edge)]",
            )}
            style={{ animationDelay: `${-i * 0.6}s` }}
          >
            <CategoryIcon name={b.icon} className="size-5" strokeWidth={2.4} />
            <b className="tabular-nums">{b.count}</b> {b.label}
          </span>
        </m.span>
      ))}
      <p aria-label={String(total)} className="relative text-[clamp(96px,22vw,280px)] font-medium leading-[0.85] tracking-[-0.06em] tabular-nums">
        {n.toLocaleString("en-IN")}
      </p>
      <p className="relative max-w-md text-balance text-xl text-(--v2-muted) md:text-2xl">things to do in {city.name}, listed on tonite.</p>
      {/* phones: the bubbles sit in a row under the number */}
      <div className="flex flex-wrap justify-center gap-2 md:hidden">
        {bubbles.map((b, i) => (
          <m.span
            key={b.key}
            initial={{ opacity: 0, scale: 0.5 }}
            animate={inView ? { opacity: 1, scale: 1 } : undefined}
            transition={{ delay: 0.4 + i * 0.08, type: "spring", stiffness: 360, damping: 16 }}
            className={cn(STICKERS[i % STICKERS.length], "inline-flex items-center gap-1.5 rounded-full border-2 border-(--v2-edge) px-3 py-1.5 text-sm font-semibold", i % 2 ? "rotate-2" : "-rotate-2")}
          >
            <CategoryIcon name={b.icon} className="size-4" strokeWidth={2.4} />
            <b className="tabular-nums">{b.count}</b> {b.label}
          </m.span>
        ))}
      </div>
    </section>
  );
}

/* ───────────── Rails ───────────── */

function RailV2({ rail }: { rail: HomeRail }) {
  return (
    <Reveal className="flex flex-col gap-5 pt-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-medium leading-tight tracking-tight md:text-[36px]">{rail.title}</h2>
          {rail.subtitle && <p className="mt-1 text-(--v2-muted)">{rail.subtitle}</p>}
        </div>
        {rail.href && (
          <Link href={rail.href} className="group inline-flex shrink-0 items-center gap-1.5 rounded-full border border-(--v2-line-strong) px-4 py-2 text-sm font-semibold transition-colors hover:bg-(--v2-ink) hover:text-(--v2-page)">
            See all <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 pt-1 md:-mx-8 md:scroll-px-8 md:gap-6 md:px-8">
        {rail.items.map((c) => (
          <div key={c.id} className="w-[220px] flex-none snap-start md:w-[260px]">
            <ProductCard card={c} />
          </div>
        ))}
      </div>
    </Reveal>
  );
}

/* ───────────── Host band ───────────── */

function HostBand() {
  return (
    <Reveal className="pt-10">
      <section className="relative overflow-hidden rounded-[48px] bg-(--v2-band) px-7 py-14 text-plum md:rounded-full md:px-20 md:py-16">
        <div className="flex flex-col items-start gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex text-(--v2-accent)" aria-hidden>
              <ChevronRight className={cn(s.nudge, "-mr-3 size-9")} strokeWidth={3} />
              <ChevronRight className={cn(s.nudge, "-mr-3 size-9")} strokeWidth={3} />
              <ChevronRight className={cn(s.nudge, "size-9")} strokeWidth={3} />
            </span>
            <h2 className="text-[32px] font-medium leading-tight tracking-tight md:text-[48px]">Run something people love?</h2>
          </div>
          <Link href="/for-hosts" className={cn(BTN, "border-plum bg-tangerine text-plum shadow-[4px_4px_0_var(--color-plum)] hover:shadow-[6px_6px_0_var(--color-plum)]")}>
            List your event <ArrowRight className="size-5" />
          </Link>
        </div>
      </section>
    </Reveal>
  );
}
