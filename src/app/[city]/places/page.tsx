import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { placeTypeCounts } from "@/services/places";
import { indexableTypes } from "@/services/places-seo";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { itemList } from "@/lib/seo-itemlist";
import { placesIndexPath } from "@/lib/seo-places";
import { PLACE_TYPES, placeTypePath, type PlaceType } from "@/lib/places";
import { EmptyState } from "@/components/ui/states";
import { Crumbs, FsqAttribution, PlaceTypeIcon } from "@/components/places/place-ui";

type Params = Promise<{ city: string }>;

const loadCounts = cache((city: string) => or404(placeTypeCounts(city)));
async function load(params: Params) {
  const { city } = await params;
  const { city: c, counts } = await loadCounts(city);
  const types = (Object.keys(PLACE_TYPES) as PlaceType[]).filter((t) => counts.has(t)).map((t) => ({ info: PLACE_TYPES[t], ...counts.get(t)! }));
  return { city: c, types, indexable: indexableTypes(counts).length > 0 };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city, types, indexable } = await load(params);
  const title = `Places in ${city.name}`;
  const top = types.slice(0, 5).map((t) => t.info.plural.toLowerCase());
  return {
    title,
    description: `Find ${top.length ? top.join(", ") : "places"} and more in ${city.name}: addresses, maps, hours and what's on.`,
    alternates: { canonical: abs(placesIndexPath(city.slug)) },
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title, url: abs(placesIndexPath(city.slug)), type: "website" },
  };
}

/** A city's places, by type: the hub that links every type list. */
export default async function PlacesIndexPage({ params }: { params: Params }) {
  const { city, types } = await load(params);
  const path = placesIndexPath(city.slug);
  const crumbs = [
    { name: city.name, path: `/${city.slug}` },
    { name: "Places", path },
  ];
  const total = types.reduce((n, t) => n + t.total, 0);

  return (
    <main className="mx-auto flex max-w-[1080px] flex-col gap-5 pb-10 pt-4 md:px-8 md:pt-8">
      <JsonLd data={breadcrumbs(crumbs)} />
      {types.length > 0 && <JsonLd data={itemList(types.map((t) => ({ href: placeTypePath(city.slug, t.info.id) })), { name: `Places in ${city.name}`, path })} />}

      <div className="flex flex-col gap-1">
        <Crumbs crumbs={crumbs} />
        <div className="px-5 md:px-0">
          <h1 className="font-display text-2xl font-extrabold md:text-4xl">Places in {city.name}</h1>
          <p className="mt-1 text-muted">Restaurants, cafes, hotels, gyms and more, with addresses, maps and hours.</p>
        </div>
      </div>

      {types.length === 0 ? (
        <div className="px-5 md:px-0">
          <EmptyState title="No places listed yet" body={`We haven't added places in ${city.name} yet. Check back soon.`} />
        </div>
      ) : (
        <>
          <p className="px-5 text-[13px] text-muted md:px-0">
            <b className="text-ink">{total}</b> {total === 1 ? "place" : "places"}
          </p>
          <ul className="grid grid-cols-1 gap-3 px-5 sm:grid-cols-2 md:px-0 lg:grid-cols-3">
            {types.map((t) => (
              <li key={t.info.id}>
                <Link href={placeTypePath(city.slug, t.info.id)} className="flex items-center gap-3.5 rounded-2xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong">
                  <span className="grid size-[46px] shrink-0 place-items-center rounded-[14px] bg-tint text-brand">
                    <PlaceTypeIcon type={t.info.id} className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold">{t.info.plural}</span>
                    <span className="block text-[13px] text-muted">
                      {t.total} {t.total === 1 ? "place" : "places"}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <FsqAttribution className="pt-4" />
        </>
      )}
    </main>
  );
}
