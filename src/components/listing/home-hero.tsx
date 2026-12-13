"use client";

import useEmblaCarousel from "embla-carousel-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { ListingCard } from "@/contracts";
import { Cover } from "@/components/ui/cover";
import { CategoryIcon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { featuredMeta } from "./featured-meta";

export type CategorySlide = { id: string; name: string; icon: string; href: string; headline: string; blurb: string; cards: ListingCard[] };

/**
 * The three colour signatures from the brand playbook, as fixed panels (they read the same in both themes).
 * Each names its text, quiet text, accent, button and control colours.
 */
const PALETTES = [
  { panel: "bg-feature text-cream", quiet: "text-feature-muted", accent: "text-tangerine", button: "bg-tangerine text-plum", glow: "bg-tangerine", control: "bg-white/12 text-cream hover:bg-white/20", dot: "bg-cream", dotOff: "bg-cream/35" },
  { panel: "bg-tangerine text-plum", quiet: "text-plum/80", accent: "text-plum", button: "bg-plum text-cream", glow: "bg-cream", control: "bg-plum/12 text-plum hover:bg-plum/20", dot: "bg-plum", dotOff: "bg-plum/30" },
  { panel: "bg-cream text-plum", quiet: "text-plum/75", accent: "text-plum", button: "bg-plum text-cream", glow: "bg-tangerine", control: "bg-plum/10 text-plum hover:bg-plum/15", dot: "bg-plum", dotOff: "bg-plum/25" },
];

const SLIDE = "relative flex h-[448px] flex-col overflow-hidden md:h-[430px] md:flex-row md:items-stretch";
const COPY = "relative flex flex-1 flex-col justify-end gap-2.5 p-5 pb-14 md:justify-center md:gap-3.5 md:p-12 md:pb-12";
const TITLE = "font-display-hero text-[30px] leading-[1.04] md:text-[52px] md:leading-[1.02]";
const CTA = "mt-1.5 inline-flex h-11 items-center gap-2 self-start rounded-xl px-5 text-sm font-semibold transition-transform duration-200 group-hover:translate-x-0.5 md:h-12";

/**
 * Home hero. Shows the events an admin has featured; when none are, one slide per category that has
 * something on, each with a fan of what is coming up. Autoplays unless the visitor prefers less motion,
 * and pauses while they hover or tab into it.
 */
export function HomeHero({ featured, categories, className }: { featured: ListingCard[]; categories: CategorySlide[]; className?: string }) {
  const count = featured.length || categories.length;
  const [ref, api] = useEmblaCarousel({ loop: count > 1, align: "start", duration: 28 });
  const [index, setIndex] = useState(0);
  const paused = useRef(false);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setIndex(api.selectedScrollSnap());
    api.on("select", onSelect);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = reduce || count < 2 ? null : setInterval(() => !paused.current && !document.hidden && api.scrollNext(), 6000);
    return () => {
      api.off("select", onSelect);
      if (t) clearInterval(t);
    };
  }, [api, count]);

  const go = useCallback((i: number) => api?.scrollTo(i), [api]);
  if (!count) return null;

  const p = featured.length ? PALETTES[0] : PALETTES[index % PALETTES.length];
  const names = featured.length ? featured.map((c) => c.title) : categories.map((c) => c.name);

  return (
    <section
      aria-roledescription="carousel"
      aria-label={featured.length ? "Featured events" : "Browse by category"}
      className={cn("relative px-5 md:px-0", className)}
      onPointerEnter={() => (paused.current = true)}
      onPointerLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
    >
      <div className="overflow-hidden rounded-[28px]" ref={ref}>
        <div className="flex">
          {featured.length
            ? featured.map((c, i) => <EventSlide key={c.id} card={c} first={i === 0} label={`${i + 1} of ${count}`} />)
            : categories.map((c, i) => <CategorySlideView key={c.id} slide={c} palette={PALETTES[i % PALETTES.length]} first={i === 0} label={`${i + 1} of ${count}`} />)}
        </div>
      </div>

      {count > 1 && (
        <div className="absolute inset-x-5 bottom-3 flex items-center justify-between px-4 md:inset-x-0 md:bottom-5 md:px-12">
          <div className="flex" role="tablist" aria-label="Choose slide">
            {names.map((n, i) => (
              <button key={i} role="tab" aria-selected={i === index} aria-label={`Show ${n}`} onClick={() => go(i)} className="grid h-8 min-w-5 place-items-center px-[3px]">
                <span className={cn("block h-1.5 rounded-full transition-colors duration-200", i === index ? cn("w-6", p.dot) : cn("w-1.5", p.dotOff))} />
              </button>
            ))}
          </div>
          <div className="flex gap-2 max-md:hidden">
            <button aria-label="Previous slide" onClick={() => api?.scrollPrev()} className={cn("grid size-10 place-items-center rounded-full transition-colors", p.control)}>
              <ArrowLeft className="size-[20px]" aria-hidden />
            </button>
            <button aria-label="Next slide" onClick={() => api?.scrollNext()} className={cn("grid size-10 place-items-center rounded-full transition-colors", p.control)}>
              <ArrowRight className="size-[20px]" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function EventSlide({ card: c, first, label }: { card: ListingCard; first: boolean; label: string }) {
  const p = PALETTES[0];
  const poster = c.media[0];
  return (
    <div className="min-w-0 flex-[0_0_100%]" aria-roledescription="slide" aria-label={label}>
      <Link href={c.href} className={cn("group", SLIDE, p.panel)}>
        {poster ? (
          // The poster, blurred, lights the whole panel; the sharp copy sits on the right so its text is never cropped.
          <>
            <Image src={poster} alt="" aria-hidden fill sizes="64px" className="scale-125 object-cover opacity-45 blur-3xl" />
            <span className="absolute inset-0 bg-gradient-to-t from-feature via-feature/70 to-feature/20 md:bg-gradient-to-r md:via-feature/75" aria-hidden />
          </>
        ) : (
          <Lamp glow={p.glow} />
        )}
        {poster && (
          <div className="relative mx-auto mt-5 h-[192px] w-[152px] flex-none md:order-2 md:my-auto md:ml-0 md:mr-16 md:h-[340px] md:w-[264px]">
            <div className="relative size-full overflow-hidden rounded-2xl shadow-poster ring-1 ring-white/15 transition-transform duration-500 group-hover:-translate-y-1 md:rounded-3xl">
              <Cover media={c.media} tone={c.tone} icon={c.icon} alt={c.title} fit="contain" priority={first} sizes="(max-width: 768px) 150px, 264px" className="size-full" />
            </div>
          </div>
        )}
        <div className={COPY}>
          <p className={cn("text-xs font-semibold", p.accent)}>Featured · {c.subcategoryLabel ?? c.categoryLabel}</p>
          <h2 className={cn(TITLE, "line-clamp-3 max-w-[16ch] pb-[0.14em]")}>{c.title}</h2>
          <p className={cn("truncate text-sm md:text-base", p.quiet)}>{featuredMeta(c)}</p>
          <span className={cn(CTA, p.button)}>
            {c.ctaLabel} <ArrowRight className="size-4" aria-hidden />
          </span>
        </div>
      </Link>
    </div>
  );
}

// A level row on phones; on desktop the middle poster sits a step higher, like prints hung on a wall.
const HANG = ["md:translate-y-5", "md:-translate-y-5", "md:translate-y-5"];

function CategorySlideView({ slide: s, palette: p, first, label }: { slide: CategorySlide; palette: (typeof PALETTES)[number]; first: boolean; label: string }) {
  const cards = s.cards.slice(0, 3);
  return (
    <div className="min-w-0 flex-[0_0_100%]" aria-roledescription="slide" aria-label={label}>
      <Link href={s.href} className={cn("group", SLIDE, p.panel)}>
        <Lamp glow={p.glow} />
        <div className="relative flex flex-none items-start justify-center gap-3 px-5 pt-5 md:order-2 md:h-full md:w-[52%] md:items-center md:justify-end md:gap-4 md:px-0 md:pr-12 md:pt-0">
          {cards.length ? (
            cards.map((c, i) => (
              <div key={c.id} className={cn("relative aspect-[3/4] w-[31%] flex-none overflow-hidden rounded-xl shadow-poster ring-1 ring-black/10 md:w-[32%] md:rounded-2xl", HANG[i])}>
                <Cover media={c.media} tone={c.tone} icon={c.icon} alt="" priority={first} sizes="(max-width: 768px) 110px, 200px" className="size-full" />
              </div>
            ))
          ) : (
            <span className={cn("grid size-28 place-items-center rounded-full md:size-44", p.button)}>
              <CategoryIcon name={s.icon} className="size-12 md:size-20" strokeWidth={1.8} />
            </span>
          )}
        </div>
        <div className={COPY}>
          <p className={cn("flex items-center gap-2 text-xs font-semibold", p.accent)}>
            <CategoryIcon name={s.icon} className="size-4" strokeWidth={1.8} /> {s.name}
          </p>
          <h2 className={cn(TITLE, "max-w-[13ch]")}>{s.headline}</h2>
          <p className={cn("max-w-[38ch] text-sm md:text-base", p.quiet)}>{s.blurb}</p>
          <span className={cn(CTA, p.button)}>
            See {s.name.toLowerCase()} <ArrowRight className="size-4" aria-hidden />
          </span>
        </div>
      </Link>
    </div>
  );
}

/** The brand's spotlight, as light: a lamp high on the right and the pool it throws. Decoration only. */
function Lamp({ glow }: { glow: string }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <span className={cn("absolute right-[18%] top-0 h-full w-[46%] opacity-[0.09] [clip-path:polygon(46%_0,54%_0,100%_100%,0_100%)] max-md:hidden", glow)} />
    </span>
  );
}
