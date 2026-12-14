import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, MapPin, Sparkles } from "lucide-react";
import { indexableTypes, PLACE_TYPE_GROUPS, placesHub } from "@/services/places-seo";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { itemList } from "@/lib/seo-itemlist";
import { placeMediaUrl, placePath, placesIndexPath } from "@/lib/seo-places";
import { PLACE_TYPES, placeTypePath, type PlaceType } from "@/lib/places";
import { cn, SITE_NAME } from "@/lib/utils";
import { EmptyState } from "@/components/ui/states";
import { ListingCard } from "@/components/listing/listing-card";
import { Crumbs, PageSection, PlaceTypeIcon } from "@/components/places/place-ui";

type Params = Promise<{ city: string }>;

const loadHub = cache((city: string) => or404(placesHub(city)));
async function load(params: Params) {
  const { city } = await params;
  const hub = await loadHub(city);
  return { ...hub, indexable: indexableTypes(hub.counts).length > 0 };
}

/** Band colours, one per theme group (cycled). */
const BAND = ["bg-tone-0", "bg-tone-1", "bg-tone-2", "bg-tone-3", "bg-tint"];

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city, counts, indexable } = await load(params);
  const title = `Places in ${city.name}`;
  const top = (Object.keys(PLACE_TYPES) as PlaceType[]).filter((t) => counts.has(t)).slice(0, 5).map((t) => PLACE_TYPES[t].plural.toLowerCase());
  return {
    title,
    description: `Find ${top.length ? top.join(", ") : "places"} and more in ${city.name}: neighbourhoods, addresses, maps and what's on.`,
    alternates: { canonical: abs(placesIndexPath(city.slug)) },
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title, url: abs(placesIndexPath(city.slug)), type: "website" },
  };
}

/** A city's places hub: themed bands of types, neighbourhoods, curated places and what's on. */
export default async function PlacesIndexPage({ params }: { params: Params }) {
  const { city, counts, total, neighbourhoods, curated, events } = await load(params);
  const path = placesIndexPath(city.slug);
  const crumbs = [
    { name: city.name, path: `/${city.slug}` },
    { name: "Places", path },
  ];
  const groups = PLACE_TYPE_GROUPS.map((g) => ({ ...g, types: g.types.filter((t) => counts.has(t)) })).filter((g) => g.types.length);
  const typeList = (Object.keys(PLACE_TYPES) as PlaceType[]).filter((t) => counts.has(t));
  const biggest = [...typeList].sort((a, b) => counts.get(b)!.total - counts.get(a)!.total).slice(0, 3);

  return (
    <main className="mx-auto flex max-w-[1080px] flex-col gap-10 pb-12 pt-4 md:gap-14 md:px-8 md:pt-8">
      <JsonLd data={breadcrumbs(crumbs)} />
      {typeList.length > 0 && <JsonLd data={itemList(typeList.map((t) => ({ href: placeTypePath(city.slug, t) })), { name: `Places in ${city.name}`, path })} />}

      <div className="flex flex-col gap-4">
        <Crumbs crumbs={crumbs} />
        <header className="mx-5 overflow-hidden rounded-[28px] bg-feature px-6 py-8 text-white md:mx-0 md:px-10 md:py-12">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/60">City guide</p>
          <h1 className="mt-2 font-display text-[34px] font-medium leading-[1.05] md:text-[56px]">
            Places in {city.name}
          </h1>
          <p className="mt-3 max-w-xl text-[15px] text-white/75 md:text-lg">
            Where to eat, drink, stay, play and wander: {total.toLocaleString("en-IN")} places across {neighbourhoods.length ? `${neighbourhoods.length}+ neighbourhoods` : city.name}.
          </p>
          {biggest.length > 0 && (
            <ul className="mt-6 flex flex-wrap gap-2">
              {biggest.map((t) => (
                <li key={t}>
                  <Link href={placeTypePath(city.slug, t)} className="inline-flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/20">
                    <PlaceTypeIcon type={t} className="size-4" />
                    {PLACE_TYPES[t].plural}
                    <span className="text-white/60">{counts.get(t)!.total}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </header>
      </div>

      {typeList.length === 0 ? (
        <div className="px-5 md:px-0">
          <EmptyState title="No places listed yet" body={`We haven't added places in ${city.name} yet. Check back soon.`} />
        </div>
      ) : (
        <>
          {curated.length > 0 && (
            <PageSection id="picks" title={`${SITE_NAME} picks`} sub="Places we've written up, with photos, must-trys and notes">
              <ul className="grid grid-cols-1 gap-3 px-5 sm:grid-cols-2 md:px-0 lg:grid-cols-3">
                {curated.map((v) => (
                  <li key={v.place.id}>
                    <Link href={placePath(city.slug, v.place.slug)} className="group flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-surface transition-colors hover:border-line-strong">
                      {v.place.media[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={placeMediaUrl(v.place.media[0])} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />
                      ) : (
                        <span className="grid aspect-[16/10] place-items-center bg-tint text-brand">
                          <PlaceTypeIcon type={v.place.type} className="size-10" />
                        </span>
                      )}
                      <span className="flex flex-1 flex-col gap-1 p-4">
                        <span className="text-xs font-semibold text-brand">{[v.type.label, v.area?.name].filter(Boolean).join(" · ")}</span>
                        <span className="text-[17px] font-semibold leading-snug">{v.place.name}</span>
                        {v.place.editorial?.mustTry[0] && (
                          <span className="inline-flex items-center gap-1 text-[13px] text-muted">
                            <Sparkles className="size-3.5" aria-hidden /> Try the {v.place.editorial.mustTry[0].name}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </PageSection>
          )}

          {groups.map((g, gi) => (
            <section key={g.id} aria-labelledby={`${g.id}-h`} className={cn("mx-5 flex flex-col gap-5 rounded-[28px] p-5 md:mx-0 md:p-8", BAND[gi % BAND.length])}>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 id={`${g.id}-h`} className="font-display text-2xl font-medium leading-tight md:text-[32px]">
                    {g.title}
                  </h2>
                  <p className="text-sm text-ink-2">{g.blurb}</p>
                </div>
                <p className="text-sm font-semibold text-ink-2">{g.types.reduce((n, t) => n + counts.get(t)!.total, 0)} places</p>
              </div>
              <ul className={cn("grid grid-cols-2 gap-3", g.types.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2")}>
                {g.types.map((t, i) => {
                  // A big lead tile only when the rest fill whole rows around it (mobile: 2 per row; md: 2×2 beside it).
                  const n = g.types.length;
                  const lead = i === 0 && n >= 3 && (n - 1) % 2 === 0;
                  const tall = lead && n >= 5;
                  return (
                    <li key={t} className={cn(lead && "col-span-2 md:col-span-1", tall && "md:row-span-2")}>
                      <Link
                        href={placeTypePath(city.slug, t)}
                        className={cn(
                          "group flex h-full flex-col justify-between gap-6 rounded-2xl bg-surface p-4 transition-transform hover:-translate-y-0.5",
                          tall && "md:p-6",
                        )}
                      >
                        <span className={cn("grid place-items-center rounded-xl bg-tint text-brand", tall ? "size-14" : "size-11")}>
                          <PlaceTypeIcon type={t} className={tall ? "size-7" : "size-5"} />
                        </span>
                        <span className="flex items-end justify-between gap-2">
                          <span>
                            <span className={cn("block font-semibold leading-tight", tall ? "text-xl md:text-2xl" : "text-[15px]")}>{PLACE_TYPES[t].plural}</span>
                            <span className="block text-[13px] text-muted">
                              {counts.get(t)!.total} {counts.get(t)!.total === 1 ? "place" : "places"}
                            </span>
                          </span>
                          <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {neighbourhoods.length > 0 && (
            <PageSection id="neighbourhoods" title="By neighbourhood" sub={`Where things are in ${city.name}`}>
              <ul className="grid grid-cols-1 gap-3 px-5 sm:grid-cols-2 md:px-0 lg:grid-cols-3">
                {neighbourhoods.map((n) => (
                  <li key={n.slug} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="inline-flex items-center gap-1.5 text-[17px] font-semibold">
                        <MapPin className="size-4 text-brand" aria-hidden /> {n.name}
                      </p>
                      <span className="text-[13px] text-muted">{n.total} places</span>
                    </div>
                    <ul className="flex flex-wrap gap-1.5">
                      {n.top.map((t) => (
                        <li key={t.type}>
                          <Link
                            href={`${placeTypePath(city.slug, t.type)}?area=${n.slug}`}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-[13px] font-semibold hover:border-ink/30"
                          >
                            {PLACE_TYPES[t.type].plural} <span className="text-muted">{t.count}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </PageSection>
          )}

          {events.length > 0 && (
            <PageSection id="on" title={`On soon in ${city.name}`} sub="Events at places around the city">
              <div className="grid grid-cols-1 gap-y-6 px-5 sm:grid-cols-2 sm:gap-x-5 md:px-0 lg:grid-cols-3">
                {events.map((c) => (
                  <ListingCard key={c.id} card={c} layout="feature" />
                ))}
              </div>
              <Link href={`/${city.slug}`} className="inline-flex items-center gap-1 px-5 text-sm font-semibold text-brand-ink hover:underline md:px-0">
                Everything on in {city.name} <ChevronRight className="size-4" />
              </Link>
            </PageSection>
          )}
        </>
      )}
    </main>
  );
}
