import Link from "next/link";
import { Quote, Star } from "lucide-react";
import type { PlaceEditorial } from "@/contracts";
import { formatKm } from "@/lib/places-nearby";
import { placeMediaUrl } from "@/lib/seo-places";
import type { NeighbourPlace } from "@/services/places-seo";
import { PageSection, PlaceList, PlaceRow } from "./place-ui";

/** Extra sections of a place page: photos, our rating, editorial content, map and place lists. Server components. */

/**
 * Photos: a cover-plus-four mosaic with 5 or more, otherwise up to three equal tiles (one photo = one
 * wide image). A scroll strip on mobile.
 */
export function PlacePhotos({ media, name }: { media: string[]; name: string }) {
  if (!media.length) return null;
  const mosaic = media.length >= 5;
  const shown = media.slice(0, mosaic ? 5 : 3);
  const grid = mosaic ? "md:grid-cols-4 md:grid-rows-2" : shown.length === 1 ? "md:grid-cols-1" : shown.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3";
  return (
    <div className={`flex snap-x gap-2 overflow-x-auto px-5 md:grid md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden ${grid}`}>
      {shown.map((m, i) => (
        // Media are our own uploads at /media/<id> (sized on upload), so a plain <img> is fine.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={m}
          src={placeMediaUrl(m)}
          alt={i === 0 ? name : `${name}, photo ${i + 1}`}
          loading={i === 0 ? "eager" : "lazy"}
          className={[
            "shrink-0 snap-start rounded-2xl object-cover md:w-full",
            shown.length === 1 ? "aspect-[16/9] w-full md:aspect-[21/9]" : "aspect-[4/3] w-[80%]",
            mosaic && i === 0 ? "md:col-span-2 md:row-span-2 md:aspect-auto md:h-full" : "",
          ].join(" ")}
        />
      ))}
    </div>
  );
}

/** Our blended rating (reviews and summaries we hold; never Google's). */
export function OwnRating({ rating, count }: { rating: number | null | undefined; count: number | undefined }) {
  if (rating == null || !count) return null;
  return (
    <p className="inline-flex items-center gap-1.5 text-sm">
      <Star className="size-4 fill-amber-400 text-amber-400" aria-hidden />
      <b>{rating.toFixed(1)}</b>
      <span className="text-muted">
        · {count.toLocaleString("en-IN")} {count === 1 ? "rating" : "ratings"}
      </span>
    </p>
  );
}

export function MustTry({ items }: { items: PlaceEditorial["mustTry"] }) {
  if (!items.length) return null;
  return (
    <ol className="grid gap-2 sm:grid-cols-2">
      {items.map((m, i) => (
        <li key={i} className="flex gap-3 rounded-2xl border border-line bg-surface p-3.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-tint text-xs font-bold text-brand">{i + 1}</span>
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold leading-snug">{m.name}</span>
            {m.note && <span className="block text-[13px] text-muted">{m.note}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Notes({ text }: { text: string | null | undefined }) {
  if (!text?.trim()) return null;
  return (
    <div className="flex flex-col gap-3">
      {text.split(/\n\s*\n/).map((para, i) => (
        <p key={i} className="whitespace-pre-line text-[15px] leading-relaxed text-ink-2">
          {para.trim()}
        </p>
      ))}
    </div>
  );
}

export function Testimonials({ items }: { items: PlaceEditorial["testimonials"] }) {
  if (!items.length) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((t, i) => (
        <li key={i}>
          <figure className="flex h-full flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
            <Quote className="size-5 text-brand" aria-hidden />
            <blockquote className="flex-1 text-[15px] leading-relaxed text-ink-2">{t.quote}</blockquote>
            <figcaption className="text-[13px]">
              <span className="font-semibold">{t.author}</span>
              {t.context && <span className="text-muted"> · {t.context}</span>}
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}

/** Keyless Google Maps embed of the pin (CSP allows www.google.com frames). */
export function PlaceMap({ lat, lng, name }: { lat: number; lng: number; name: string }) {
  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-field">
      <iframe
        title={`Map of ${name}`}
        src={`https://www.google.com/maps?q=${lat},${lng}&z=16&output=embed`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        className="block aspect-[4/3] w-full border-0"
      />
    </div>
  );
}

/** A section of neighbouring places (curated, similar or nearby). */
export function NeighbourSection({ id, title, sub, items, citySlug }: { id: string; title: string; sub?: string; items: NeighbourPlace[]; citySlug: string }) {
  if (!items.length) return null;
  return (
    <PageSection id={id} title={title} sub={sub}>
      <PlaceList>
        {items.map((n) => {
          const p = n.view.place;
          const elsewhere = n.citySlug !== citySlug;
          const detail = n.shared.length ? n.shared.map(cap).join(", ") : p.cuisines.slice(0, 2).join(", ") || p.address;
          return (
            <PlaceRow
              key={p.id}
              citySlug={n.citySlug}
              place={p}
              typeLabel={n.view.type.label}
              areaName={n.view.area?.name}
              sub={detail}
              aside={elsewhere ? null : n.km != null ? formatKm(n.km) : null}
            />
          );
        })}
      </PlaceList>
    </PageSection>
  );
}

/** Internal links to the lists this place belongs to. */
export function ExploreLinks({ links }: { links: { href: string; label: string }[] }) {
  if (!links.length) return null;
  return (
    <div className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
      <p className="text-lg font-semibold leading-snug">Explore</p>
      <ul className="flex flex-col gap-2">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="text-sm font-semibold text-brand-ink hover:underline">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
