import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { placesByCity } from "@/services/places";
import { areaFacets, placeTypeListIndexable } from "@/services/places-seo";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { itemList } from "@/lib/seo-itemlist";
import { placePath, placesIndexPath } from "@/lib/seo-places";
import { placeTypeBySlug, placeTypePath } from "@/lib/places";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/states";
import { Crumbs } from "@/components/places/place-ui";
import { placeTypeTheme } from "@/components/places/themes";

type Params = Promise<{ city: string; type: string }>;
type Search = Promise<{ area?: string | string[]; page?: string | string[] }>;

const PAGE_SIZE = 60;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// All places of the type in the city (the area filter and paging are applied in memory).
const loadType = cache((city: string, typeSlug: string) => {
  const type = placeTypeBySlug(typeSlug);
  if (!type) notFound();
  return or404(placesByCity(city, { type: type.id })).then((r) => ({ ...r, type }));
});

async function load(params: Params, searchParams: Search) {
  const [{ city, type }, sp] = await Promise.all([params, searchParams]);
  const r = await loadType(city, type);
  const areas = areaFacets(r.places);
  const areaSlug = one(sp.area);
  const area = areaSlug ? (areas.find((a) => a.slug === areaSlug) ?? null) : null;
  if (areaSlug && !area) notFound();
  const filtered = area ? r.places.filter((v) => v.area?.slug === area.slug) : r.places;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.floor(Number(one(sp.page)) || 1);
  if (page < 1 || page > pages) notFound();
  const indexableCount = r.places.filter((v) => v.indexable).length;
  return { ...r, areas, area, filtered, page, pages, shown: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), indexableCount };
}

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const d = await load(params, searchParams);
  const where = d.area ? `${d.area.name}, ${d.city.name}` : d.city.name;
  const title = `${d.type.plural} in ${where}${d.page > 1 ? ` (page ${d.page})` : ""}`;
  const base = placeTypePath(d.city.slug, d.type.id);
  // Only the unfiltered first page is indexable; area and later pages are noindex, follow (self-canonical).
  const indexable = !d.area && d.page === 1 && placeTypeListIndexable(d.indexableCount);
  const q = new URLSearchParams();
  if (d.area) q.set("area", d.area.slug);
  if (d.page > 1) q.set("page", String(d.page));
  const self = q.size ? `${base}?${q}` : base;
  return {
    title,
    description: `${d.filtered.length} ${d.filtered.length === 1 ? d.type.label.toLowerCase() : d.type.plural.toLowerCase()} in ${where}, with addresses, maps and opening hours.`,
    alternates: { canonical: abs(self) },
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title, url: abs(self), type: "website" },
  };
}

/** `/<city>/places/<type>`: every public place of one type in a city, A–Z, filterable by area. */
export default async function PlaceTypePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const d = await load(params, searchParams);
  const { city, type, area } = d;
  const base = placeTypePath(city.slug, type.id);
  const crumbs = [
    { name: city.name, path: `/${city.slug}` },
    { name: "Places", path: placesIndexPath(city.slug) },
    { name: type.plural, path: base },
  ];
  const title = `${type.plural} in ${area ? `${area.name}, ` : ""}${city.name}`;
  const theme = placeTypeTheme(type.id);
  const themeProps = { city, type, area, all: d.places, filtered: d.filtered, isLanding: !area && d.page === 1 };
  const href = (opts: { area?: string | null; page?: number }) => {
    const q = new URLSearchParams();
    if (opts.area) q.set("area", opts.area);
    if (opts.page && opts.page > 1) q.set("page", String(opts.page));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <main className="mx-auto flex max-w-[1080px] flex-col gap-4 pb-10 pt-4 md:px-8 md:pt-8">
      <JsonLd data={breadcrumbs(crumbs)} />
      {d.shown.length > 0 && <JsonLd data={itemList(d.shown.map((v) => ({ href: placePath(city.slug, v.place.slug) })), { name: title, path: base })} />}

      <div className="flex flex-col gap-1">
        <Crumbs crumbs={crumbs} />
        <div className="px-5 md:px-0">
          <theme.Hero {...themeProps} title={title} />
        </div>
      </div>

      {d.areas.length > 1 && (
        <nav aria-label="Filter by area" className="no-scrollbar flex items-center gap-2 overflow-x-auto px-5 md:px-0">
          {[{ slug: null as string | null, name: "All areas", count: d.places.length }, ...d.areas].map((a) => {
            const active = (area?.slug ?? null) === a.slug;
            return (
              <Link
                key={a.slug ?? "all"}
                href={href({ area: a.slug })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors",
                  active ? "border-ink bg-ink text-surface" : "border-line-strong bg-surface hover:border-ink/30",
                )}
              >
                {a.name} <span className={active ? "text-surface/70" : "text-muted"}>{a.count}</span>
              </Link>
            );
          })}
        </nav>
      )}

      {theme.Highlights && themeProps.isLanding && d.filtered.length > 0 && (
        <div className="px-5 empty:hidden md:px-0">
          <theme.Highlights {...themeProps} />
        </div>
      )}

      <p className="px-5 text-[13px] text-muted md:px-0">
        {d.filtered.length ? (
          <>
            <b className="text-ink">{d.filtered.length}</b> {d.filtered.length === 1 ? type.label.toLowerCase() : type.plural.toLowerCase()}
            {d.pages > 1 && ` · page ${d.page} of ${d.pages}`}
          </>
        ) : (
          "Nothing listed yet"
        )}
      </p>

      {d.shown.length === 0 ? (
        <div className="px-5 md:px-0">
          <EmptyState
            title={`No ${type.plural.toLowerCase()} listed yet`}
            body={`We haven't added ${type.plural.toLowerCase()} in ${city.name} yet.`}
            action={
              <Link href={placesIndexPath(city.slug)} className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-semibold text-surface">
                All places in {city.name}
              </Link>
            }
          />
        </div>
      ) : (
        <ul className={cn("px-5 md:px-0", theme.listClassName)}>
          {d.shown.map((v, i) => (
            <theme.Card key={v.place.id} view={v} citySlug={city.slug} index={i} />
          ))}
        </ul>
      )}

      {d.pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3 px-5 pt-4 md:px-0">
          {d.page > 1 ? (
            <Link href={href({ area: area?.slug, page: d.page - 1 })} rel="prev" className="inline-flex h-10 items-center gap-1 rounded-full border border-line-strong bg-surface px-3.5 text-sm font-semibold hover:border-ink/30">
              <ChevronLeft className="size-4" /> Previous
            </Link>
          ) : (
            <span />
          )}
          {d.page < d.pages && (
            <Link href={href({ area: area?.slug, page: d.page + 1 })} rel="next" className="inline-flex h-10 items-center gap-1 rounded-full border border-line-strong bg-surface px-3.5 text-sm font-semibold hover:border-ink/30">
              Next <ChevronRight className="size-4" />
            </Link>
          )}
        </nav>
      )}

    </main>
  );
}
