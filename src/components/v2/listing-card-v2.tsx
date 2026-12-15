"use client";

import Link from "next/link";
import { ArrowUpRight, Star } from "lucide-react";
import type { ListingCard as Card } from "@/contracts";
import { Cover } from "@/components/ui/cover";
import { SaveButton } from "@/components/listing/save-button";
import { cn } from "@/lib/utils";
import s from "./v2.module.css";

/** Flat bordered card that lifts onto a hard shadow on hover; press drops it back. */
const SHELL =
  "group flex flex-col overflow-hidden rounded-2xl border border-(--v2-line-strong) bg-(--v2-panel) text-(--v2-ink) transition-[transform,box-shadow,border-color] duration-200 hover:-translate-x-1 hover:-translate-y-1 hover:border-(--v2-ink) hover:shadow-[6px_6px_0_var(--v2-shadow)] active:translate-x-0 active:translate-y-0 active:shadow-none";

function PriceTag({ card, className }: { card: Card; className?: string }) {
  const free = card.priceFrom === null;
  const label = free ? (card.ctaLabel.toLowerCase().includes("rsvp") ? "Free · RSVP" : "Free") : card.priceLabel.replace(" onwards", "+");
  return (
    <span
      className={cn(
        s.tag,
        "inline-flex h-7 items-center whitespace-nowrap pl-2.5 text-sm font-bold text-plum transition-transform duration-300 group-hover:-rotate-2",
        free ? "bg-[#86dba9]" : "bg-tangerine",
        className,
      )}
    >
      {label}
    </span>
  );
}

function DateSticker({ badge }: { badge: NonNullable<Card["badge"]> }) {
  return (
    <span className="absolute left-3 top-3 -rotate-6 rounded-lg border-2 border-(--v2-edge) bg-cream px-2 py-1 text-center text-[11px] font-bold leading-[1.1] text-plum shadow-[3px_3px_0_var(--v2-edge)] transition-transform duration-300 group-hover:rotate-3 group-hover:scale-110">
      {badge.top}
      <br />
      {badge.bottom}
    </span>
  );
}

function Flags({ card, className }: { card: Card; className?: string }) {
  if (!card.featured && !card.urgency) return null;
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      {card.featured && (
        <span className="inline-flex h-6 items-center gap-1 rounded-full border-2 border-(--v2-edge) bg-[#f4d06f] px-2 text-[11px] font-bold text-plum">
          <Star className="size-3 fill-current" aria-hidden /> Featured
        </span>
      )}
      {card.urgency && <span className="inline-flex h-6 items-center rounded-full bg-(--v2-page) px-2.5 text-[11px] font-semibold text-(--v2-accent)">{card.urgency}</span>}
    </span>
  );
}

function Rating({ card }: { card: Card }) {
  if (!card.rating) return null;
  return (
    <span className="flex items-center gap-1 text-sm">
      <Star className="size-3.5 fill-current" aria-hidden /> {card.rating.toFixed(1)}
      {card.ratingCount ? <span className="text-(--v2-muted)">({card.ratingCount})</span> : null}
    </span>
  );
}

/** v2 look for every ListingCard layout (see components/listing/listing-card.tsx). */
export function ListingCardV2({ card, layout = "poster", priority }: { card: Card; layout?: "poster" | "feature" | "row"; priority?: boolean }) {
  const label = card.subcategoryLabel ?? card.categoryLabel;
  const venue = card.kind === "venue";

  if (layout === "row")
    return (
      <Link
        href={card.href}
        className="group flex items-center gap-3 rounded-2xl border border-(--v2-line-strong) bg-(--v2-panel) p-2.5 text-(--v2-ink) transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_4px_0_var(--v2-shadow)]"
      >
        <Cover media={card.media} tone={card.tone} icon={card.icon} alt="" sizes="72px" className="size-[72px] flex-none rounded-xl border border-(--v2-line-strong)" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span data-card-title className="truncate text-[15px] font-semibold">
            {card.title}
            {venue && card.areaName && !card.title.includes(card.areaName) ? ` · ${card.areaName}` : ""}
          </span>
          <span className="truncate text-xs text-(--v2-muted)">{venue ? card.subcategoryLabel : `${card.whenLabel} · ${card.areaName}`}</span>
          <PriceTag card={card} className="h-6 self-start text-xs" />
        </span>
        <ArrowUpRight className="size-5 flex-none text-(--v2-muted) transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-(--v2-ink)" />
      </Link>
    );

  if (layout === "feature")
    return (
      <Link href={card.href} className={SHELL}>
        <span className="relative block overflow-hidden border-b border-(--v2-line-strong)">
          <Cover
            media={card.media}
            tone={card.tone}
            icon={card.icon}
            alt=""
            priority={priority}
            fit="contain"
            sizes="(max-width: 640px) 100vw, 400px"
            className="aspect-[16/10] w-full transition-transform duration-500 group-hover:scale-[1.04]"
          />
          {card.badge && <DateSticker badge={card.badge} />}
          <Flags card={card} className="absolute bottom-3 left-3" />
          <SaveButton id={card.id} title={card.title} size="md" className="absolute right-2 top-2 border-2 border-(--v2-edge) bg-(--v2-panel)" />
        </span>
        <span className="flex flex-1 flex-col gap-1.5 p-4">
          <span className="text-xs font-semibold text-(--v2-accent)">{venue ? label : card.whenLabel}</span>
          <span data-card-title className="line-clamp-2 text-[18px] font-semibold leading-snug">{card.title}</span>
          <span className="truncate text-[13px] text-(--v2-muted)">
            {venue ? `${card.areaName} · ${card.whenLabel}` : [card.venueName, card.areaName].filter(Boolean).join(", ")}
          </span>
          <Rating card={card} />
        </span>
        <span className="flex items-center justify-between border-t border-(--v2-line-strong) px-4 py-3">
          <PriceTag card={card} />
          <span className="text-sm font-semibold text-(--v2-accent) opacity-0 transition-opacity duration-200 group-hover:opacity-100">{card.ctaLabel} →</span>
        </span>
      </Link>
    );

  return (
    <Link href={card.href} className={cn(SHELL, "w-[180px] shrink-0 snap-start md:w-[calc((100%-60px)/4)]")}>
      <span className="relative block overflow-hidden border-b border-(--v2-line-strong)">
        <Cover
          media={card.media}
          tone={card.tone}
          icon={card.icon}
          alt=""
          priority={priority}
          sizes="(max-width: 768px) 180px, 300px"
          className={cn("w-full transition-transform duration-500 group-hover:scale-[1.05]", venue ? "aspect-[4/3]" : "aspect-[4/5]")}
        />
        {card.badge && <DateSticker badge={card.badge} />}
        <SaveButton id={card.id} title={card.title} className="absolute right-2 top-2" />
        <Flags card={card} className="absolute bottom-2.5 left-2.5 right-2.5" />
      </span>
      <span className="flex flex-1 flex-col gap-1.5 p-3.5">
        <span className="truncate text-xs font-semibold text-(--v2-accent)">{label}</span>
        <span data-card-title className="line-clamp-2 text-[15px] font-semibold leading-snug md:text-base">{card.title}</span>
        <span className="truncate text-sm text-(--v2-muted)">{venue ? card.areaName : card.whenLabel}</span>
        <Rating card={card} />
      </span>
      <span className="border-t border-(--v2-line-strong) p-3.5">
        <PriceTag card={card} />
      </span>
    </Link>
  );
}
