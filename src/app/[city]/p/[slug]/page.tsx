import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { ArrowUpRight, Clock, Globe, IndianRupee, MapPin, Phone } from "lucide-react";
import { placeBySlug } from "@/services/places";
import { placeActivity, placeNeighbours } from "@/services/places-seo";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { brandCityPath, brandPath, placeJsonLd, placeMapUrl, placeMediaUrl, placePath, placesIndexPath, priceRangeLabel, websiteUrl } from "@/lib/seo-places";
import { placeTypePath } from "@/lib/places";
import { Fact, Pills, Section } from "@/components/listing/detail-parts";
import { ListingCard } from "@/components/listing/listing-card";
import { ShareButton } from "@/components/listing/share-button";
import { GoogleRating } from "@/components/places/google-rating";
import { ClaimCta } from "@/components/places/claim-cta";
import { Crumbs, OpeningHoursTable, PageSection, PlaceList, PlaceRow, PlaceTypeIcon } from "@/components/places/place-ui";
import { ExploreLinks, MustTry, NeighbourSection, Notes, OwnRating, PlaceMap, PlacePhotos, Testimonials } from "@/components/places/place-extras";
import { PLACE_TYPES } from "@/lib/places";
import { SITE_NAME } from "@/lib/utils";

type Params = Promise<{ city: string; slug: string }>;

// Shared by generateMetadata and the page, so the data loads once per request.
const loadPlace = cache((city: string, slug: string) => or404(placeBySlug(city, slug)));
async function load(params: Params) {
  const { city, slug } = await params;
  return loadPlace(city, slug);
}

/** "Café Coffee Day, Dharampeth": the area is added unless the name already says it. */
function nameWithArea(name: string, area: string | null | undefined) {
  return area && !name.toLowerCase().includes(area.toLowerCase()) ? `${name}, ${area}` : name;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await load(params);
  const url = abs(placePath(p.city.slug, p.place.slug));
  const title = `${nameWithArea(p.place.name, p.area?.name)} — ${p.type.label} in ${p.city.name}`;
  const bits = [
    `${p.place.name} is a ${p.type.label.toLowerCase()} in ${p.area ? `${p.area.name}, ` : ""}${p.city.name}.`,
    p.place.address ? `Address: ${p.place.address}.` : null,
    p.place.cuisines.length ? `${p.place.cuisines.slice(0, 3).join(", ")}.` : null,
    p.place.description,
  ];
  const description = bits.filter(Boolean).join(" ").slice(0, 300);
  return {
    title,
    description,
    alternates: { canonical: url },
    ...(p.indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title, description, url, type: "website", ...(p.place.media[0] ? { images: [abs(placeMediaUrl(p.place.media[0]))] } : {}) },
  };
}

export default async function PlacePage({ params }: { params: Params }) {
  const p = await load(params);
  const { place, city, area, brand, type } = p;
  const [{ events, atPlace, venue }, neighbours] = await Promise.all([placeActivity(p), placeNeighbours(p)]);
  const ed = place.editorial;
  const typePath = placeTypePath(city.slug, place.type);
  const explore = [
    ...(area ? [{ href: `${typePath}?area=${area.slug}`, label: `${type.plural} in ${area.name}` }] : []),
    { href: typePath, label: `All ${type.plural.toLowerCase()} in ${city.name}` },
    { href: placesIndexPath(city.slug), label: `Places in ${city.name}` },
    { href: `/${city.slug}`, label: `What's on in ${city.name}` },
  ];
  const path = placePath(city.slug, place.slug);
  const crumbs = [
    { name: city.name, path: `/${city.slug}` },
    { name: "Places", path: placesIndexPath(city.slug) },
    { name: type.plural, path: placeTypePath(city.slug, place.type) },
    { name: place.name, path },
  ];
  const others = p.otherLocations;
  const othersHere = others.filter((o) => o.city.id === city.id);
  const site = websiteUrl(place.website);
  const instagram = place.instagram?.replace(/^@/, "");
  const price = priceRangeLabel(place.priceRange);
  const mapUrl = placeMapUrl(place);
  const tags = [...place.cuisines, ...place.tags.filter((t) => !place.cuisines.includes(t))];

  return (
    <main className="mx-auto flex max-w-[1080px] flex-col gap-8 pb-10 pt-4 md:px-8 md:pt-8">
      <JsonLd
        data={[
          placeJsonLd({ place, schemaType: p.schemaType, city, brand, events: events.filter((e) => atPlace.has(e.id)) }),
          breadcrumbs(crumbs),
        ]}
      />

      <div className="flex flex-col gap-4">
        <Crumbs crumbs={crumbs} />
        <header className="flex flex-col gap-4 px-5 md:px-0">
          <div className="flex items-start gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-tint text-brand md:size-16" aria-hidden>
              <PlaceTypeIcon type={place.type} className="size-6 md:size-7" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-xs font-semibold text-brand">
                {type.label}
                {area && ` · ${area.name}`}
              </p>
              <h1 className="font-display text-[28px] font-medium leading-[1.08] md:text-[44px]">{place.name}</h1>
              <p className="text-[13px] text-muted">
                {brand.name !== place.name || others.length ? (
                  <>
                    By{" "}
                    <Link href={brandPath(brand.slug)} className="font-semibold text-ink hover:text-brand-ink hover:underline">
                      {brand.name}
                    </Link>
                    {others.length > 0 && ` · ${others.length + 1} locations`}
                    {" · "}
                  </>
                ) : null}
                {city.name}, {city.state}
              </p>
            </div>
            <ShareButton title={place.name} className="max-md:hidden" />
          </div>

          <OwnRating rating={place.rating} count={place.ratingCount} />
          <GoogleRating placeId={place.googlePlaceId} placeName={place.name} />

          <ul className="flex flex-wrap gap-2">
            <li>
              <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-surface">
                <MapPin className="size-4" aria-hidden /> Directions
              </a>
            </li>
            {place.phone && (
              <li>
                <a href={`tel:${place.phone}`} className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold hover:border-ink/30">
                  <Phone className="size-4 text-brand" aria-hidden /> Call
                </a>
              </li>
            )}
            {site && (
              <li>
                <a href={site} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold hover:border-ink/30">
                  <Globe className="size-4 text-brand" aria-hidden /> Website
                </a>
              </li>
            )}
            {instagram && (
              <li>
                <a href={`https://www.instagram.com/${instagram}`} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold hover:border-ink/30">
                  @{instagram}
                </a>
              </li>
            )}
            <li className="md:hidden">
              <ShareButton title={place.name} />
            </li>
          </ul>
        </header>
        <PlacePhotos media={place.media} name={place.name} />
      </div>

      <div className="grid gap-8 px-5 md:grid-cols-[minmax(0,1fr)_340px] md:gap-10 md:px-0">
        <div className="flex min-w-0 flex-col gap-7">
          <ul className="flex flex-col gap-4">
            <Fact
              icon={<MapPin />}
              title={place.address ?? [area?.name, city.name].filter(Boolean).join(", ")}
              sub={[area?.name, city.name, place.postcode].filter(Boolean).join(" · ")}
              action={
                <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-line-strong px-3 text-sm font-semibold hover:border-ink/30">
                  Map <ArrowUpRight className="size-4" aria-hidden />
                </a>
              }
            />
            {place.phone && <Fact icon={<Phone />} title={formatPhone(place.phone)} sub="Phone" action={<a href={`tel:${place.phone}`} className="inline-flex h-10 shrink-0 items-center rounded-xl border border-line-strong px-3 text-sm font-semibold hover:border-ink/30">Call</a>} />}
            {price && <Fact icon={<IndianRupee />} title={price} sub="Price range" />}
            {place.openingHours && place.openingHours.length === 0 && <Fact icon={<Clock />} title="No regular opening hours" />}
          </ul>

          {ed && ed.mustTry.length > 0 && (
            <Section title="Must try">
              <MustTry items={ed.mustTry} />
            </Section>
          )}

          {ed?.notes && (
            <Section title="Good to know">
              <Notes text={ed.notes} />
            </Section>
          )}

          {place.openingHours && place.openingHours.length > 0 && (
            <Section title="Opening hours">
              <OpeningHoursTable hours={place.openingHours} />
            </Section>
          )}

          {tags.length > 0 && (
            <Section title={place.cuisines.length ? "Cuisines & more" : "Tags"}>
              <Pills items={tags} />
            </Section>
          )}

          {place.description && (
            <Section title="About">
              {place.description.split("\n\n").map((para, i) => (
                <p key={i} className="text-[15px] leading-relaxed text-ink-2">
                  {para}
                </p>
              ))}
            </Section>
          )}

          {ed && ed.testimonials.length > 0 && (
            <Section title="What people say">
              <Testimonials items={ed.testimonials} />
            </Section>
          )}

          {venue && (
            <Section title="Book a court here">
              <ListingCard card={venue} layout="row" />
            </Section>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <PlaceMap lat={place.lat} lng={place.lng} name={place.name} />
          {p.claimable && (
            <div className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
              <p className="text-lg font-semibold leading-snug">Own or run {place.name}?</p>
              <p className="text-sm text-muted">Claim this page to fix details, add photos and hours, and take bookings for your events.</p>
              <div>
                <ClaimCta brandSlug={brand.slug} placeId={place.id} />
              </div>
            </div>
          )}
          {othersHere.length > 0 && (
            <div className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
              <p className="text-lg font-semibold leading-snug">
                {brand.name} in {city.name}
              </p>
              <p className="text-sm text-muted">
                {othersHere.length + 1} locations.{" "}
                <Link href={brandCityPath(brand.slug, city.slug)} className="font-semibold text-brand hover:underline">
                  See all
                </Link>
              </p>
            </div>
          )}
          <ExploreLinks links={explore} />
        </aside>
      </div>

      <NeighbourSection id="recommended" title="Recommended" sub={ed?.picksNote ?? `Hand-picked by the ${SITE_NAME} team`} items={neighbours.picks} citySlug={city.slug} />

      {events.length > 0 && (
        <PageSection id="upcoming" title="Upcoming here" sub={`${events.length} ${events.length === 1 ? "event" : "events"}${brand.claimed ? ` at ${place.name} and by ${brand.name} in ${city.name}` : ` at ${place.name}`}`}>
          <div className="grid grid-cols-1 gap-y-6 px-5 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-8 md:px-0 lg:grid-cols-3">
            {events.map((c, i) => (
              <ListingCard key={c.id} card={c} layout="feature" priority={i < 2} />
            ))}
          </div>
        </PageSection>
      )}

      {others.length > 0 && (
        <PageSection id="locations" title={`Other ${brand.name} locations`} sub={`${others.length} more`}>
          <PlaceList>
            {others.map((o) => (
              <PlaceRow
                key={o.place.id}
                citySlug={o.city.slug}
                place={o.place}
                typeLabel={PLACE_TYPES[o.place.type].label}
                sub={o.city.id === city.id ? o.place.address : `${o.city.name}${o.place.address ? ` · ${o.place.address}` : ""}`}
              />
            ))}
          </PlaceList>
        </PageSection>
      )}

      <NeighbourSection
        id="similar"
        title={`Similar ${type.plural.toLowerCase()} nearby`}
        sub={area ? `Close to ${place.name} in and around ${area.name}` : `Close to ${place.name}`}
        items={neighbours.similar}
        citySlug={city.slug}
      />

      <NeighbourSection id="nearby" title="Also nearby" sub="Other places close by" items={neighbours.nearby} citySlug={city.slug} />
    </main>
  );
}

/** +917122345678 → +91 71223 45678 */
function formatPhone(e164: string) {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}
