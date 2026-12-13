import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getAreas, getCategories, getCity, resolveCategory } from "@/services/catalog";
import { cityPageCounts, searchListings, type PriceFilter, type SortKey } from "@/services/discover";
import { EVENTS_SLUG, shownUnderEvents } from "@/lib/event-groups";
import { Explorer, type ExplorerFilters } from "@/components/listing/explorer";
import { breadcrumbs, JsonLd } from "@/lib/seo";
import { itemList } from "@/lib/seo-itemlist";
import { currentMonthSlug } from "@/services/time-pages";
import { BrowseByDate } from "./time-view";
import { sportBlurb, sportPlaces } from "@/lib/sport-words";
import { isPlayBand, sportTheme } from "@/lib/sports/themes";
import { getSportPage } from "@/services/sport-page";

export type CategoryParams = Promise<{ city: string; category: string; sub?: string }>;
export type CategorySearch = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function loadCategory(params: CategoryParams) {
  const { city: citySlug, category: catSlug, sub: subSlug } = await params;
  const [city, resolved] = await Promise.all([getCity(citySlug), resolveCategory(catSlug, subSlug)]);
  if (!city || !resolved) notFound();
  return { city, ...resolved };
}

export function categoryTitle(name: string, sub: string | undefined, city: string, isSports: boolean) {
  if (isSports) return sub ? `${sportPlaces(sub)} in ${city}` : `Sports courts & turfs in ${city}`;
  return `${sub ?? name} in ${city}`;
}

export async function CategoryView({ params, searchParams }: { params: CategoryParams; searchParams: CategorySearch }) {
  const { city, category, sub } = await loadCategory(params);
  const sp = await searchParams;
  const filters: ExplorerFilters = {
    when: one(sp.when),
    price: one(sp.price),
    min: one(sp.min),
    max: one(sp.max),
    area: one(sp.area),
    sort: one(sp.sort),
  };
  const isSports = category.slug === "sports";
  // Sports-only filters; ignored (and dropped from the URL state) everywhere else.
  if (isSports) {
    const time = one(sp.time);
    if (isPlayBand(time)) filters.time = time;
    for (const k of ["covered", "gear", "offpeak"] as const) if (one(sp[k]) === "1") filters[k] = "1";
  }
  const [initial, areas, cats] = await Promise.all([
    searchListings({
      city: city.slug,
      category: category.slug,
      sub: sub?.slug,
      ...filters,
      price: filters.price as PriceFilter,
      sort: filters.sort as SortKey,
      min: filters.min ? Number(filters.min) : undefined,
      max: filters.max ? Number(filters.max) : undefined,
      time: filters.time as never,
      covered: filters.covered === "1",
      gear: filters.gear === "1",
      offpeak: filters.offpeak === "1",
      kind: undefined,
    }),
    getAreas(city.id),
    getCategories(),
  ]);
  // Live numbers for the time-of-day shortcuts and, for sports with their own look, the header.
  const sportPage = isSports ? await getSportPage(city, sub?.slug) : null;
  const theme = sportTheme(sub?.slug);
  const title = categoryTitle(category.name, sub?.name, city.name, isSports);
  // Meetups and activities are presented as part of Events (src/lib/event-groups.ts): their pages show
  // the Events chip row with their own chip lit, and sit under Events in the breadcrumb.
  const events = category.slug === EVENTS_SLUG ? category : shownUnderEvents(category.slug) ? cats.find((c) => c.parentId === null && c.slug === EVENTS_SLUG) : undefined;
  const { counts } = events ? await cityPageCounts(city) : { counts: null };
  const chips = events && [
    { href: `/${city.slug}/${events.slug}`, label: "All", active: category.id === events.id && !sub },
    ...cats.filter((c) => c.parentId === events.id && !c.hidden).map((c) => ({ href: `/${city.slug}/${events.slug}/${c.slug}`, label: c.name, active: sub?.id === c.id })),
    // A chip for each of them that has something on, or that you are looking at.
    ...cats
      .filter((c) => c.parentId === null && shownUnderEvents(c.slug) && !c.hidden && (c.id === category.id || (counts?.get(`/${city.slug}/${c.slug}`) ?? 0) > 0))
      .map((c) => ({ href: `/${city.slug}/${c.slug}`, label: c.name, active: c.id === category.id })),
  ];
  const crumbs = [
    { name: city.name, path: `/${city.slug}` },
    ...(events && events.id !== category.id ? [{ name: events.name, path: `/${city.slug}/${events.slug}` }] : []),
    { name: category.name, path: `/${city.slug}/${category.slug}` },
    ...(sub ? [{ name: sub.name, path: `/${city.slug}/${category.slug}/${sub.slug}` }] : []),
  ];

  return (
    <main className="mx-auto flex max-w-[1280px] flex-col gap-4 pb-8 pt-4 md:px-8 md:pt-8">
      <JsonLd data={breadcrumbs(crumbs)} />
      {initial.items.length > 0 && <JsonLd data={itemList(initial.items, { name: title, path: crumbs[crumbs.length - 1].path })} />}
      <Suspense>
        <Explorer
          key={`${category.slug}/${sub?.slug ?? ""}`}
          city={city.slug}
          cityName={city.name}
          category={category}
          sub={sub}
          subcategories={cats.filter((c) => c.parentId === category.id)}
          chips={chips || undefined}
          areas={areas}
          initial={initial}
          initialFilters={filters}
          showDates={!isSports}
          title={title}
          blurb={isSports ? sportBlurb(sub?.name) : category.blurb}
          crumbs={crumbs}
          sport={sportPage ? { slug: theme?.slug ?? null, intro: theme && sportPage.stats.venues ? theme.intro(sportPage.stats) : null, bands: sportPage.bands, stats: sportPage.stats, gearVenues: sportPage.gearVenues } : undefined}
        />
      </Suspense>
      <BrowseByDate city={city.slug} monthHref={isSports ? null : `/${city.slug}/${category.slug}/${currentMonthSlug()}`} className="pt-4" />
    </main>
  );
}
