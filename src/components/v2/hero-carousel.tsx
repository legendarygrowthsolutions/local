"use client";

import useEmblaCarousel from "embla-carousel-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { ListingCard as Card } from "@/contracts";
import { Cover } from "@/components/ui/cover";
import { CategoryIcon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/* Sticker colours, one per slide. Fixed (not theme tokens) so plum ink reads on them in light and dark. */
const SKINS = ["bg-tangerine", "bg-[#f4d06f]", "bg-[#f1dce6]", "bg-cream"];
const TILT = ["md:rotate-3", "md:-rotate-2", "md:rotate-2", "md:-rotate-3"];
const ROUND =
  "grid size-11 place-items-center rounded-full border-2 border-plum bg-cream text-plum shadow-[3px_3px_0_var(--color-plum)] transition-[transform,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_var(--color-plum)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none";

/**
 * The v2 home carousel: what an admin has featured, or the next things on when nothing is.
 * Autoplays unless the visitor prefers less motion, and pauses while they hover or tab into it.
 */
export function HeroCarousel({ slides, featured }: { slides: Card[]; featured: boolean }) {
  const count = slides.length;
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

  if (!count) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label={featured ? "Featured" : "Coming up"}
      className="relative"
      onPointerEnter={() => (paused.current = true)}
      onPointerLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
    >
      <div ref={ref} className="overflow-hidden rounded-[28px] border-2 border-(--v2-edge) shadow-[6px_6px_0_var(--v2-card-shadow)]">
        <div className="flex">
          {slides.map((c, i) => (
            <Slide key={c.id} card={c} i={i} featured={featured} label={`${i + 1} of ${count}`} />
          ))}
        </div>
      </div>

      {count > 1 && (
        <>
          <div className="absolute inset-x-0 bottom-1 flex justify-center" role="tablist" aria-label="Choose slide">
            {slides.map((c, i) => (
              <button key={c.id} role="tab" aria-selected={i === index} aria-label={`Show ${c.title}`} onClick={() => api?.scrollTo(i)} className="grid h-8 min-w-5 place-items-center px-[3px]">
                <span className={cn("block h-2 rounded-full border-2 border-plum transition-[width,background-color] duration-200", i === index ? "w-7 bg-plum" : "w-2 bg-transparent")} />
              </button>
            ))}
          </div>
          <button aria-label="Previous slide" onClick={() => api?.scrollPrev()} className={cn(ROUND, "absolute bottom-4 right-[4.5rem] size-10 max-md:hidden")}>
            <ArrowLeft className="size-5" strokeWidth={2.4} aria-hidden />
          </button>
          <button aria-label="Next slide" onClick={() => api?.scrollNext()} className={cn(ROUND, "absolute bottom-4 right-4 size-10 max-md:hidden")}>
            <ArrowRight className="size-5" strokeWidth={2.4} aria-hidden />
          </button>
        </>
      )}
    </section>
  );
}

function Slide({ card: c, i, featured, label }: { card: Card; i: number; featured: boolean; label: string }) {
  const kind = c.subcategoryLabel ?? c.categoryLabel;
  // The slide opens our own page for the listing, so the button never names another site.
  const cta = /^book on /i.test(c.ctaLabel) ? "See details" : c.ctaLabel;
  const long = c.title.length > 30;
  return (
    <div className="min-w-0 flex-[0_0_100%]" aria-roledescription="slide" aria-label={label}>
      {/* Phones: poster over the words. From tablet up: side by side, as tall as the window allows. */}
      <Link
        href={c.href}
        className={cn(
          "group relative flex h-full flex-col gap-5 overflow-hidden p-6 pb-11 text-plum md:h-(--h) md:flex-row md:items-center md:gap-6 md:p-7 md:pb-10 md:[--h:clamp(300px,calc(100svh-12rem),470px)]",
          SKINS[i % SKINS.length],
        )}
      >
        {/* The category's icon, oversized and faint, as the slide's backdrop. */}
        <CategoryIcon name={c.icon} aria-hidden className="pointer-events-none absolute -right-12 -top-14 size-64 rotate-12 opacity-[0.07] md:size-80" strokeWidth={1.6} />

        <div className="relative mx-auto aspect-[3/4] w-[168px] flex-none md:mx-0 md:w-[min(46%,calc((var(--h)-4.25rem)*0.75))] lg:w-[min(52%,calc((var(--h)-4.25rem)*0.75))]">
          <div
            className={cn(
              "relative size-full overflow-hidden rounded-2xl border-2 border-plum shadow-[6px_6px_0_var(--color-plum)] transition-transform duration-300 group-hover:-translate-y-1 group-hover:rotate-0 md:shadow-[8px_8px_0_var(--color-plum)]",
              TILT[i % TILT.length],
            )}
          >
            <Cover media={c.media} tone={c.tone} icon={c.icon} alt={c.title} priority={i === 0} sizes="(max-width: 768px) 168px, 320px" className="size-full" />
          </div>
        </div>

        <div className="relative flex min-w-0 flex-1 flex-col items-start gap-3">
          <p className="inline-flex max-w-full items-center gap-1.5 rounded-full border-2 border-plum bg-cream px-3 py-1 text-xs font-bold">
            <CategoryIcon name={c.icon} className="size-3.5 flex-none" strokeWidth={2.4} />
            <span className="truncate">{featured ? `Featured · ${kind}` : kind}</span>
          </p>
          <h2
            className={cn(
              "line-clamp-5 shrink-0 pb-[0.12em] font-medium tracking-[-0.03em] [overflow-wrap:anywhere]",
              long ? "text-[24px] md:text-[clamp(17px,3.2svh,26px)]" : "text-[30px] md:text-[clamp(22px,4.6svh,38px)]",
              "leading-[1.08]", // after the size: tailwind-merge drops a line-height that comes before one
            )}
          >
            {c.title}
          </h2>
          {/* When and where can clamp; the price gets its own line so it is never cut off. */}
          <div className="flex flex-col gap-0.5">
            <p className="line-clamp-2 text-[15px] font-semibold opacity-80">{[c.whenLabel, c.areaName].filter(Boolean).join(" · ")}</p>
            <p className="text-[15px] font-bold">{c.priceFrom === null ? "Free" : `from ${c.priceLabel.replace(" onwards", "")}`}</p>
          </div>
          <span className="mt-1 inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border-2 border-plum bg-plum px-4 text-[15px] font-semibold text-cream shadow-[4px_4px_0_rgb(71_9_55/0.3)] transition-transform duration-150 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5">
            {cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
          </span>
        </div>
      </Link>
    </div>
  );
}
