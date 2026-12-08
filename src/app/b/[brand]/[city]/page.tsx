import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { brandInCity } from "@/services/places";
import { BRAND_CITY_MIN_PLACES } from "@/services/places-seo";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { itemList } from "@/lib/seo-itemlist";
import { brandCityPath, brandJsonLd, brandPath, placePath } from "@/lib/seo-places";
import { SITE_NAME } from "@/lib/utils";
import { AppChrome } from "@/components/layout/app-chrome";
import { ListingCard } from "@/components/listing/listing-card";
import { ShareButton } from "@/components/listing/share-button";
import { ClaimCta } from "@/components/places/claim-cta";
import { Crumbs, FsqAttribution, PageSection, PlaceList, PlaceRow } from "@/components/places/place-ui";

type Params = Promise<{ brand: string; city: string }>;

/**
 * Loads the brand in the city. Only brands with ≥ BRAND_CITY_MIN_PLACES places there get this page:
 * one place → redirect to it (temporary: a second location would bring this page back); none → 404.
 */
const loadBrandCity = cache(async (brand: string, city: string) => {
  const d = await or404(brandInCity(brand, city));
  if (d.places.length === 1) redirect(placePath(d.city.slug, d.places[0].place.slug));
  if (d.places.length < BRAND_CITY_MIN_PLACES) notFound();
  return d;
});
async function load(params: Params) {
  const { brand, city } = await params;
  return loadBrandCity(brand, city);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const d = await load(params);
  const url = abs(brandCityPath(d.brand.slug, d.city.slug));
  const title = `${d.brand.name} in ${d.city.name} (${d.places.length} locations)`;
  const areas = [...new Set(d.places.map((v) => v.area?.name).filter(Boolean))];
  const description = `${d.places.length} ${d.brand.name} locations in ${d.city.name}${areas.length ? `: ${areas.slice(0, 6).join(", ")}` : ""}. Addresses, maps and hours.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    ...(d.indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title, description, url, type: "website" },
  };
}

/** `/b/<brand>/<city>`: every location of a multi-location brand in one city. */
export default async function BrandCityPage({ params }: { params: Params }) {
  const d = await load(params);
  const { brand, city, places, events, venues } = d;
  const path = brandCityPath(brand.slug, city.slug);
  const crumbs = [
    { name: SITE_NAME, path: "/" },
    { name: brand.name, path: brandPath(brand.slug) },
    { name: city.name, path },
  ];

  return (
    <AppChrome cityId={city.id}>
      <main className="mx-auto flex max-w-[1080px] flex-col gap-7 pb-10 pt-4 md:px-8 md:pt-8">
        <JsonLd
          data={[
            brandJsonLd({ brand, places: places.map((v) => ({ citySlug: city.slug, slug: v.place.slug })), cities: [city], events }),
            itemList(places.map((v) => ({ href: placePath(city.slug, v.place.slug) })), { name: `${brand.name} in ${city.name}`, path }),
            breadcrumbs(crumbs),
          ]}
        />

        <div className="flex flex-col gap-2">
          <Crumbs crumbs={crumbs} />
          <div className="flex items-start justify-between gap-3 px-5 md:px-0">
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-extrabold md:text-4xl">
                {brand.name} in {city.name}
              </h1>
              <p className="mt-1 text-muted">
                {places.length} locations ·{" "}
                <Link href={brandPath(brand.slug)} className="font-semibold text-brand hover:underline">
                  About {brand.name}
                </Link>
              </p>
            </div>
            <ShareButton title={`${brand.name} in ${city.name}`} />
          </div>
        </div>

        <PageSection id="locations" title="Locations">
          <PlaceList>
            {places.map((v) => (
              <PlaceRow key={v.place.id} citySlug={city.slug} place={v.place} typeLabel={v.type.label} areaName={v.area?.name} />
            ))}
          </PlaceList>
        </PageSection>

        {events.length > 0 && (
          <PageSection id="upcoming" title={`Upcoming in ${city.name}`}>
            <div className="grid grid-cols-1 gap-y-6 px-5 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-8 md:px-0 lg:grid-cols-3">
              {events.map((c, i) => (
                <ListingCard key={c.id} card={c} layout="feature" priority={i < 2} />
              ))}
            </div>
          </PageSection>
        )}

        {venues.length > 0 && (
          <PageSection id="venues" title="Courts & venues">
            <div className="grid grid-cols-1 gap-3 px-5 md:px-0 lg:grid-cols-2 lg:gap-x-5">
              {venues.map((c) => (
                <ListingCard key={c.id} card={c} layout="row" />
              ))}
            </div>
          </PageSection>
        )}

        {!brand.claimed && (
          <div className="mx-5 flex flex-col gap-3 rounded-2xl border border-dashed border-line-strong p-4 sm:flex-row sm:items-center sm:justify-between md:mx-0">
            <p className="text-sm text-muted">
              <b className="text-ink">Run {brand.name}?</b> Claim it to update these locations and list events.
            </p>
            <ClaimCta brandSlug={brand.slug} />
          </div>
        )}

        {places.some((v) => v.place.source === "fsq") && <FsqAttribution />}
      </main>
    </AppChrome>
  );
}
