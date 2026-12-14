import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Search } from "lucide-react";
import { getCities, getCity } from "@/services/catalog";
import { getHome } from "@/services/discover";
import { getSessionUser } from "@/lib/session";
import { HomeHero, type CategorySlide } from "@/components/listing/home-hero";
import { Rail } from "@/components/listing/rail";
import { SpotlightRail } from "@/components/listing/spotlight-rail";
import { CategoryIcon } from "@/components/ui/icon";
import { Avatar } from "@/components/ui/avatar";
import { CitySwitcher } from "@/components/city/city-switcher";
import { HostPromo } from "@/components/listing/host-promo";
import { JsonLd, organization, abs } from "@/lib/seo";
import { SITE_NAME } from "@/lib/utils";
import { getDesign } from "@/lib/design-server";
import { HomeV2 } from "@/components/v2/home-v2";
import { getHomeV2Props } from "@/components/v2/home-data";

export async function generateMetadata({ params }: { params: Promise<{ city: string }> }): Promise<Metadata> {
  const { city: slug } = await params;
  const city = await getCity(slug);
  if (!city) return {};
  return {
    title: `Things to do in ${city.name}: events, workshops & sports`,
    description: `Discover the best events, workshops, meetups, exhibitions and sports courts in ${city.name}. Book tickets and slots in seconds on ${SITE_NAME}`,
    alternates: { canonical: abs(`/${city.slug}`) },
    openGraph: { title: `Things to do in ${city.name}`, url: abs(`/${city.slug}`) },
  };
}

const HERO_COPY: Record<string, { headline: string; blurb: string }> = {
  events: { headline: "Something's on tonight.", blurb: "Gigs, comedy, theatre and festivals. Pick a night and go." },
  sports: { headline: "Get a game in.", blurb: "Courts and turfs you can book by the hour, and games looking for players." },
  workshops: { headline: "Make something with your hands.", blurb: "Pottery, art, cooking and more, taught in small groups." },
  meetups: { headline: "Meet your people.", blurb: "Run clubs, book circles and communities that meet every week." },
  exhibitions: { headline: "Go and see it in person.", blurb: "Art shows, pop-ups and expos around the city." },
  competitions: { headline: "Enter. Play. Win.", blurb: "Tournaments, quizzes and contests open for entries." },
  activities: { headline: "A day out, sorted.", blurb: "Things to do with friends and family this week." },
};

export default async function CityHome({ params }: { params: Promise<{ city: string }> }) {
  const { city: slug } = await params;
  const city = await getCity(slug);
  if (!city) notFound();
  const user = await getSessionUser();
  if ((await getDesign()) === "v2") {
    return (
      <>
        <JsonLd data={organization()} />
        <HomeV2 {...await getHomeV2Props(city, user)} />
      </>
    );
  }
  const home = await getHome(city.slug, user);
  // With nothing featured, the hero introduces each category that has something on, with what is coming up in it.
  const seen = new Set<string>();
  const pool = [...home.quickFilters.flatMap((f) => f.items), ...home.rails.flatMap((r) => r.items)].filter((c) => !seen.has(c.id) && seen.add(c.id));
  const slides: CategorySlide[] = home.featured.length
    ? []
    : home.categories
        .map((c) => {
          // Posters first, so the fan is as lively as the listings allow.
          const cards = pool.filter((x) => x.categorySlug === c.slug).sort((x, y) => Number(!!y.media[0]) - Number(!!x.media[0]));
          const copy = HERO_COPY[c.slug] ?? { headline: `${c.name} in ${city.name}`, blurb: `See what's on and book in a tap.` };
          return { id: c.id, name: c.name, icon: c.icon, href: `/${city.slug}/${c.slug}`, ...copy, cards };
        })
        .filter((c) => c.cards.length > 0)
        .slice(0, 5);

  return (
    <main className="mx-auto flex max-w-[1280px] flex-col gap-5 pb-8 md:gap-10 md:px-8 md:pt-8">
      <JsonLd data={organization()} />
      <h1 className="sr-only">Things to do in {city.name}</h1>

      {/* Phone top (wireframe 05) */}
      <div className="flex flex-col gap-5 px-5 pt-4 md:hidden">
        <div className="flex h-11 items-center justify-between">
          {(await getCities()).length > 1 ? (
            <CitySwitcher city={city.slug} cityName={city.name} variant="stacked" />
          ) : (
            // One city live: nothing to switch to, so the name is a plain heading.
            <p className="flex flex-col">
              <span className="text-[11px] font-medium text-muted">Exploring</span>
              <span className="font-display text-[24px] font-medium leading-tight">{city.name}</span>
            </p>
          )}
          {user ? (
            <Link href="/me" aria-label="Your profile">
              <Avatar name={user.name} src={user.avatar} className="size-[44px] text-sm" />
            </Link>
          ) : (
            <Link href={`/login?next=/${city.slug}`} className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-semibold text-surface">
              Log in
            </Link>
          )}
        </div>
        <Link href={`/${city.slug}/search`} className="flex h-[52px] items-center gap-2.5 rounded-2xl border border-line bg-surface px-3.5 text-[15px] text-muted">
          <Search className="size-5" aria-hidden /> Search events and venues
        </Link>
      </div>

      {home.featured.length === 0 && home.rails.length === 0 && home.quickFilters.length === 0 && (
        <section className="mx-5 flex flex-col items-start gap-3 rounded-[28px] bg-feature p-6 text-white md:mx-0 md:p-10">
          <p className="text-xs font-semibold text-brand-soft">New on {SITE_NAME}</p>
          <h2 className="font-display text-3xl font-medium md:text-4xl">We&apos;re just getting started in {city.name}</h2>
          <p className="max-w-lg text-feature-muted">Events, workshops and courts are being added. Run something people love? Be one of the first hosts here.</p>
          <Link href="/for-hosts" className="mt-2 inline-flex h-12 items-center rounded-xl bg-spark px-5 font-semibold text-spark-ink hover:bg-action-hover">
            Host on {SITE_NAME}
          </Link>
        </section>
      )}

      {/* Categories: icon row on phones (above the hero), tiles on desktop (below it) */}
      <nav aria-label="Categories" className="no-scrollbar -mt-1 flex gap-1.5 overflow-x-auto px-5 md:hidden">
        {home.categories.map((c) => (
          <Link key={c.id} href={`/${city.slug}/${c.slug}`} className="flex min-w-[60px] flex-none flex-col items-center gap-1.5 text-xs font-semibold">
            <span className="grid size-14 place-items-center rounded-2xl border border-line bg-surface text-brand">
              <CategoryIcon name={c.icon} className="size-6" strokeWidth={1.8} />
            </span>
            <span>{c.name}</span>
          </Link>
        ))}
      </nav>

      <HomeHero featured={home.featured} categories={slides} />

      <nav aria-label="Browse categories" className="grid grid-cols-6 gap-3 max-md:hidden">
        {home.categories.map((c) => (
          <Link key={c.id} href={`/${city.slug}/${c.slug}`} className="group flex items-center gap-2.5 rounded-2xl border border-line bg-surface px-4 py-3.5 text-sm font-semibold transition-colors hover:border-brand/40">
            <span className="grid size-[36px] flex-none place-items-center rounded-lg bg-tint text-brand">
              <CategoryIcon name={c.icon} className="size-[20px]" strokeWidth={1.8} />
            </span>
            <span className="truncate">{c.name}</span>
          </Link>
        ))}
      </nav>

      {home.quickFilters.length > 0 && <SpotlightRail filters={home.quickFilters} cityName={city.name} />}

      {home.rails.map((r, i) => (
        <div key={r.id} className="contents">
          <Rail rail={r} />
          {i === 1 && <HostPromo />}
        </div>
      ))}
    </main>
  );
}
