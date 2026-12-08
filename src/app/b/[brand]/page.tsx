import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { ArrowRight, AtSign, CalendarDays, Globe, MapPin, MessageCircle, Phone } from "lucide-react";
import { brandWithLocations } from "@/services/places";
import { BRAND_CITY_MIN_PLACES } from "@/services/places-seo";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { brandCityPath, brandJsonLd, brandPath, instagramUrl, socialUrl, websiteUrl } from "@/lib/seo-places";
import { SITE_NAME } from "@/lib/utils";
import { AppChrome } from "@/components/layout/app-chrome";
import { ListingCard } from "@/components/listing/listing-card";
import { FollowButton } from "@/components/listing/follow-button";
import { ShareButton } from "@/components/listing/share-button";
import { initials } from "@/components/ui/avatar";
import { ClaimCta } from "@/components/places/claim-cta";
import { FsqAttribution, PageSection, PlaceList, PlaceRow } from "@/components/places/place-ui";

type Params = Promise<{ brand: string }>;

// Shared by generateMetadata and the page, so the data loads once per request.
const loadBrand = cache((slug: string) => or404(brandWithLocations(slug)));
async function load(params: Params) {
  const { brand } = await params;
  return loadBrand(brand);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await load(params);
  const where = p.cities.map((c) => c.city.name).join(" & ");
  const locations = p.cities.reduce((n, c) => n + c.places.length, 0);
  const what = [
    locations ? plural(locations, "location", "locations") + (where ? ` in ${where}` : "") : null,
    p.events.length ? plural(p.events.length, "upcoming event", "upcoming events") : null,
    p.venues.length ? plural(p.venues.length, "venue", "venues") : null,
  ].filter(Boolean);
  const url = abs(brandPath(p.brand.slug));
  const description = `${p.brand.name}: ${what.join(", ") || `on ${SITE_NAME}`}. ${p.brand.bio}`.trim().slice(0, 300);
  return {
    title: `${p.brand.name}${where ? ` · ${where}` : ""}`,
    description,
    alternates: { canonical: url },
    ...(p.indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: { title: p.brand.name, description, url, type: "profile" },
  };
}

/**
 * A brand's public page (`/b/<slug>`; `/h/<slug>` redirects here): who they are, where they are
 * (every location, by city) and, for a claimed brand, everything they have on sale.
 */
export default async function BrandPage({ params }: { params: Params }) {
  const p = await load(params);
  const { brand, events, venues, cities } = p;
  const path = brandPath(brand.slug);
  const locations = cities.reduce((n, c) => n + c.places.length, 0);
  // Contact details are host-entered, so only claimed brands show them.
  const instagram = brand.claimed ? brand.instagram?.replace(/^@/, "") : null;
  const site = brand.claimed ? websiteUrl(brand.website) : null;
  const phone = brand.claimed ? brand.publicPhone : null;
  const contacts = [
    instagram && { href: instagramUrl(instagram)!, icon: AtSign, label: `${instagram} on Instagram` },
    ...(["youtube", "facebook", "x"] as const).map((k) => {
      const url = brand.claimed ? socialUrl(k, brand.links?.[k]) : null;
      return url && { href: url, icon: AtSign, label: { youtube: "YouTube", facebook: "Facebook", x: "X" }[k] };
    }),
    site && { href: site, icon: Globe, label: site.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") },
    phone && { href: `https://wa.me/91${phone}`, icon: MessageCircle, label: "WhatsApp" },
    phone && { href: `tel:+91${phone}`, icon: Phone, label: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` },
  ].filter((c): c is { href: string; icon: typeof Globe; label: string } => !!c);
  const stats = [
    { n: locations, label: locations === 1 ? "location" : "locations" },
    { n: events.length, label: "upcoming" },
    { n: venues.length, label: venues.length === 1 ? "venue" : "venues" },
    { n: p.followers, label: p.followers === 1 ? "follower" : "followers" },
  ].filter((s) => s.n > 0);
  const sections = [
    { id: "upcoming", title: "Upcoming", count: events.length, icon: CalendarDays },
    { id: "venues", title: "Courts & venues", count: venues.length, icon: MapPin },
    { id: "locations", title: "Locations", count: locations, icon: MapPin },
  ].filter((s) => s.count > 0);
  const imported = cities.some((c) => c.places.some((v) => v.place.source === "fsq"));

  return (
    <AppChrome cityId={brand.cityId}>
      <main className="mx-auto flex max-w-[1080px] flex-col gap-8 pb-10 md:gap-10 md:px-8 md:pt-6">
        <JsonLd
          data={[
            brandJsonLd({
              brand,
              places: cities.flatMap((c) => c.places.map((v) => ({ citySlug: c.city.slug, slug: v.place.slug }))),
              cities: cities.map((c) => c.city),
              events,
            }),
            breadcrumbs([
              { name: SITE_NAME, path: "/" },
              { name: brand.name, path },
            ]),
          ]}
        />

        <header className="relative overflow-hidden bg-surface md:rounded-[32px] md:border md:border-line">
          <div className="relative h-[120px] bg-tone-0 md:h-[160px]" aria-hidden>
            <div className="absolute -left-10 -top-20 size-56 rounded-full bg-brand/15 blur-3xl" />
            <div className="absolute -right-6 -top-10 size-48 rounded-full bg-spark/25 blur-3xl" />
          </div>

          <div className="flex flex-col gap-5 px-5 pb-6 md:px-10 md:pb-9">
            <div className="relative z-10 -mt-12 flex items-end justify-between gap-3 md:-mt-14">
              <span className="grid size-24 shrink-0 place-items-center rounded-full border-4 border-surface bg-brand font-display text-3xl font-extrabold text-white md:size-28 md:text-4xl" aria-hidden>
                {initials(brand.name)}
              </span>
              <div className="flex items-center gap-2 pb-1">
                <ShareButton title={`${brand.name} on ${SITE_NAME}`} className="bg-surface" />
                {brand.claimed && <FollowButton hostId={brand.id} hostName={brand.name} />}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {cities.length > 0 && <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">{cities.map((c) => c.city.name).join(" & ")}</p>}
              <h1 className="font-display text-[30px] font-extrabold leading-[1.05] md:text-[44px]">{brand.name}</h1>
              {brand.bio && <p className="max-w-2xl text-[15px] leading-relaxed text-ink-2">{brand.bio}</p>}
            </div>

            {stats.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                {stats.map((s) => (
                  <span key={s.label} className="text-muted">
                    <b className="font-display text-base font-extrabold text-ink">{s.n}</b> {s.label}
                  </span>
                ))}
              </div>
            )}

            {contacts.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label={`Contact ${brand.name}`}>
                {contacts.map((c) => (
                  <li key={c.href}>
                    <a
                      href={c.href}
                      {...(c.href.startsWith("tel:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm font-semibold hover:border-line-strong"
                    >
                      <c.icon className="size-4 text-brand" aria-hidden /> {c.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}

            {!brand.claimed && (
              <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-line-strong p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted">
                  <b className="text-ink">Is this your business?</b> Claim {brand.name} to update its details and list events.
                </p>
                <ClaimCta brandSlug={brand.slug} />
              </div>
            )}
          </div>
        </header>

        {sections.length > 1 && (
          <nav aria-label="On this page" className="no-scrollbar -mt-2 flex gap-2 overflow-x-auto px-5 md:px-0">
            {sections.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-bold hover:border-line-strong">
                <s.icon className="size-4 text-brand" aria-hidden /> {s.title} <span className="text-muted">{s.count}</span>
              </a>
            ))}
          </nav>
        )}

        {events.length > 0 && (
          <PageSection id="upcoming" title="Upcoming" sub={`${plural(events.length, "event", "events")} on sale`}>
            <div className="grid grid-cols-1 gap-y-6 px-5 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-8 md:px-0 lg:grid-cols-3">
              {events.map((c, i) => (
                <ListingCard key={c.id} card={c} layout="feature" priority={i < 2} />
              ))}
            </div>
          </PageSection>
        )}

        {venues.length > 0 && (
          <PageSection id="venues" title="Courts & venues" sub="Pick a slot and pay in seconds">
            <div className="grid grid-cols-1 gap-3 px-5 md:px-0 lg:grid-cols-2 lg:gap-x-5">
              {venues.map((c) => (
                <ListingCard key={c.id} card={c} layout="row" />
              ))}
            </div>
          </PageSection>
        )}

        {locations > 0 && (
          <section id="locations" aria-labelledby="locations-h" className="flex scroll-mt-24 flex-col gap-6">
            <h2 id="locations-h" className="px-5 font-display text-xl font-extrabold leading-tight md:px-0 md:text-[28px]">
              Locations
            </h2>
            {cities.map(({ city, places }) => (
              <div key={city.id} className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-3 px-5 md:px-0">
                  <h3 className="font-display text-lg font-extrabold">
                    {city.name} <span className="font-sans text-sm font-medium text-muted">{plural(places.length, "location", "locations")}</span>
                  </h3>
                  {places.length >= BRAND_CITY_MIN_PLACES && (
                    <Link href={brandCityPath(brand.slug, city.slug)} className="inline-flex items-center gap-1 text-sm font-bold text-brand hover:underline">
                      All in {city.name} <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  )}
                </div>
                <PlaceList>
                  {places.map((v) => (
                    <PlaceRow key={v.place.id} citySlug={city.slug} place={v.place} typeLabel={v.type.label} areaName={v.area?.name} />
                  ))}
                </PlaceList>
              </div>
            ))}
          </section>
        )}

        {sections.length === 0 && (
          <div className="mx-5 flex flex-col items-center gap-3 rounded-[24px] border border-dashed border-line-strong bg-surface px-6 py-12 text-center md:mx-0">
            <CalendarDays className="size-8 text-muted" aria-hidden />
            <p className="font-display text-xl font-extrabold">Nothing on sale right now</p>
            <p className="max-w-sm text-sm text-muted">Follow {brand.name} and we&apos;ll let you know the moment they put something up.</p>
            {brand.claimed && <FollowButton hostId={brand.id} hostName={brand.name} />}
          </div>
        )}

        {brand.claimed && (
          <p className="px-5 text-center text-[13px] text-muted md:px-0">
            {brand.name} takes bookings through {SITE_NAME}{" "}
            <Link href="/for-hosts" className="inline-flex items-center gap-1 font-bold text-brand hover:underline">
              Run something people love? Host with us <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </p>
        )}

        {imported && <FsqAttribution />}
      </main>
    </AppChrome>
  );
}
