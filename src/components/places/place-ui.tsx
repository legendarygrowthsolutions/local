import Link from "next/link";
import {
  Beer, BedDouble, Building2, ChevronLeft, ChevronRight, Clapperboard, Coffee, Drama, Dumbbell, Flower2, Landmark, MapPin, Music,
  Palette, PartyPopper, ShoppingBag, Trees, Trophy, Utensils, Waves, Wine, type LucideIcon,
} from "lucide-react";
import type { OpeningHours } from "@/contracts";
import { FSQ_ATTRIBUTION } from "@/contracts/place";
import type { PlaceType } from "@/lib/places";
import { hoursRows, placePath } from "@/lib/seo-places";
import { cn } from "@/lib/utils";

/** Shared bits of the brand and place pages. Server components. */

export interface Crumb {
  name: string;
  path: string;
}

const TYPE_ICON: Record<PlaceType, LucideIcon> = {
  restaurant: Utensils, cafe: Coffee, bar: Wine, pub: Beer, brewery: Beer, nightclub: Music, hotel: BedDouble, banquet: PartyPopper,
  "event-space": Building2, park: Trees, lake: Waves, museum: Landmark, gallery: Palette, theatre: Drama, cinema: Clapperboard,
  gym: Dumbbell, sports: Trophy, attraction: MapPin, temple: Flower2, mall: ShoppingBag,
};

export function PlaceTypeIcon({ type, className }: { type: PlaceType; className?: string }) {
  const Icon = TYPE_ICON[type] ?? MapPin;
  return <Icon className={className} aria-hidden />;
}

/** Breadcrumb trail on desktop, a back arrow to the parent on mobile. */
export function Crumbs({ crumbs, className }: { crumbs: Crumb[]; className?: string }) {
  const parent = crumbs.length > 1 ? crumbs[crumbs.length - 2] : null;
  return (
    <div className={cn("flex items-center px-5 md:px-0", className)}>
      {parent && (
        <Link href={parent.path} aria-label={`Back to ${parent.name}`} className="-ml-2.5 grid size-11 flex-none place-items-center text-ink md:hidden">
          <ChevronLeft className="size-[22px]" strokeWidth={1.8} />
        </Link>
      )}
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1 text-sm text-muted max-md:hidden">
        {crumbs.map((c, i) => (
          <span key={c.path} className="inline-flex items-center gap-1">
            {i > 0 && <ChevronRight className="size-3.5" aria-hidden />}
            {i < crumbs.length - 1 ? (
              <Link href={c.path} className="hover:text-ink">
                {c.name}
              </Link>
            ) : (
              <span className="text-ink" aria-current="page">
                {c.name}
              </span>
            )}
          </span>
        ))}
      </nav>
    </div>
  );
}

/** One place as a tappable row: type tile, name, type · area, address. */
export function PlaceRow({
  citySlug,
  place,
  typeLabel,
  areaName,
  sub,
}: {
  citySlug: string;
  place: { slug: string; name: string; type: PlaceType; address: string | null };
  typeLabel: string;
  areaName?: string | null;
  /** Replaces the address line (e.g. the brand name on a list page). */
  sub?: string | null;
}) {
  return (
    <li>
      <Link
        href={placePath(citySlug, place.slug)}
        className="flex items-center gap-3.5 rounded-2xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong"
      >
        <span className="grid size-[46px] shrink-0 place-items-center rounded-[14px] bg-tint text-brand">
          <PlaceTypeIcon type={place.type} className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold leading-snug">{place.name}</span>
          <span className="block truncate text-[13px] text-muted">{[typeLabel, areaName].filter(Boolean).join(" · ")}</span>
          {(sub ?? place.address) && <span className="block truncate text-[13px] text-muted">{sub ?? place.address}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
      </Link>
    </li>
  );
}

export function PlaceList({ children }: { children: React.ReactNode }) {
  return <ul className="grid grid-cols-1 gap-3 px-5 md:px-0 lg:grid-cols-2 lg:gap-x-5">{children}</ul>;
}

/** Foursquare attribution for pages that show imported place data. */
export function FsqAttribution({ className }: { className?: string }) {
  return <p className={cn("px-5 text-center text-[11px] text-muted md:px-0", className)}>{FSQ_ATTRIBUTION}</p>;
}

export function PageSection({ id, title, sub, children }: { id: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="flex scroll-mt-24 flex-col gap-4">
      <div className="px-5 md:px-0">
        <h2 id={`${id}-h`} className="font-display text-xl font-extrabold leading-tight md:text-[28px]">
          {title}
        </h2>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Opening hours
// ---------------------------------------------------------------------------

export function OpeningHoursTable({ hours }: { hours: OpeningHours }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-2xl border border-line bg-surface p-4 text-[15px]">
      {hoursRows(hours).map((r) => (
        <div key={r.days} className="contents">
          <dt className="font-semibold">{r.days}</dt>
          <dd className={cn("text-ink-2", r.hours === "Closed" && "text-muted")}>{r.hours}</dd>
        </div>
      ))}
    </dl>
  );
}
