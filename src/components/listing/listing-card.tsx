"use client";

import type { ListingCard as Card } from "@/contracts";
import { cn } from "@/lib/utils";
import { ListingCardV2 } from "@/components/v2/listing-card-v2";

export function UrgencyTag({ label, className }: { label: string; className?: string }) {
  const soldOut = label === "Sold out";
  return <span className={cn("inline-flex h-6 items-center rounded-lg px-2 text-[11px] font-semibold", soldOut ? "bg-feature/85 text-white" : "bg-urgent-tint text-urgent", className)}>{label}</span>;
}

/**
 * layout:
 * - "poster": portrait card with a date chip, for home rails
 * - "feature": wide cover with details beneath, for category/search lists
 * - "row": row card with a small thumbnail, for "Play near you"
 */
export function ListingCard(props: { card: Card; layout?: "poster" | "feature" | "row"; priority?: boolean }) {
  return <ListingCardV2 {...props} />;
}

export function ListingCardSkeleton({ layout = "poster" }: { layout?: "poster" | "feature" | "row" }) {
  if (layout === "row")
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-2.5">
        <div className="skeleton size-[72px] rounded-xl" />
        <div className="flex flex-1 flex-col gap-2">
          <div className="skeleton h-4 w-4/5 rounded" />
          <div className="skeleton h-3 w-1/2 rounded" />
        </div>
      </div>
    );
  if (layout === "feature")
    return (
      <div className="flex flex-col gap-2.5">
        <div className="skeleton h-[192px] rounded-3xl sm:h-auto sm:aspect-[16/10]" />
        <div className="skeleton h-3 w-28 rounded" />
        <div className="skeleton h-4 w-4/5 rounded" />
        <div className="skeleton h-3 w-3/5 rounded" />
      </div>
    );
  return (
    <div className="flex w-[160px] shrink-0 flex-col gap-1.5 md:w-[calc((100%-60px)/4)]">
      <div className="skeleton aspect-[4/5] rounded-2xl" />
      <div className="skeleton mt-1 h-3 w-16 rounded" />
      <div className="skeleton h-4 w-4/5 rounded" />
      <div className="skeleton h-3 w-3/5 rounded" />
    </div>
  );
}
