import Link from "next/link";
import {
  ArrowRight, Beer, Cake, Coffee, Croissant, CupSoda, Donut, IceCreamCone, Leaf, MapPin, Monitor, Music, Star, Utensils, Wine, type LucideIcon,
} from "lucide-react";
import { editorialIsEmpty, type Place } from "@/contracts";
import { placeTypePath, type PlaceType } from "@/lib/places";
import { placeMediaUrl, placePath, priceRangeLabel } from "@/lib/seo-places";
import { cn, SITE_NAME } from "@/lib/utils";
import type { PlaceView } from "@/services/places";
import type { PlaceTypeTheme, TypeThemeProps } from "./types";

/**
 * Eat & drink list pages: restaurants (a menu-like cuisine index and cards that lead with the cuisine),
 * cafés (a cosy counter of kinds and compact tiles), bars (a dark night look), pubs and breweries (amber
 * beer-mat rows) and nightclubs (dark ticket stubs). Everything shown is derived from the place records;
 * photos, ratings, price and editorial notes appear only when a place has them.
 */

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------

/** Labels that only restate the type ("Restaurant" under Restaurants) say nothing on a card. */
const GENERIC: Partial<Record<PlaceType, string[]>> = {
  restaurant: ["restaurant"],
  cafe: [],
  bar: ["bar"],
  pub: ["pub"],
  brewery: ["brewery"],
  nightclub: ["night club", "nightclub"],
};

const clean = (s: string) => s.replace(/ Restaurant$/, "").trim();

/** Sub-categories of a place from its cuisines and tags (Foursquare leaves as a fallback), most specific first. */
function labelsOf(p: Place, type: PlaceType): string[] {
  const generic = GENERIC[type] ?? [];
  const out: string[] = [];
  const add = (raw: string) => {
    const l = clean(raw);
    if (l && !generic.includes(l.toLowerCase()) && !out.includes(l)) out.push(l);
  };
  [...p.cuisines, ...p.tags].forEach(add);
  if (!out.length) {
    for (const c of p.fsqCategories) {
      if (!/^(Dining and Drinking|Arts and Entertainment) > /.test(c)) continue;
      add(c.split(" > ").pop() ?? "");
    }
  }
  // "Asian" usually sits next to a more telling label (Indian, Chinese): put it last.
  return out.sort((a, b) => Number(a === "Asian") - Number(b === "Asian"));
}

interface Facet {
  label: string;
  count: number;
  /** The area with the most places carrying this label (only when it has 2 or more). */
  top: { slug: string; name: string; count: number } | null;
}

function facets(views: PlaceView[], type: PlaceType): Facet[] {
  const m = new Map<string, { count: number; areas: Map<string, { slug: string; name: string; count: number }> }>();
  for (const v of views) {
    for (const l of labelsOf(v.place, type)) {
      const f = m.get(l) ?? { count: 0, areas: new Map() };
      f.count++;
      if (v.area) {
        const a = f.areas.get(v.area.slug) ?? { slug: v.area.slug, name: v.area.name, count: 0 };
        a.count++;
        f.areas.set(v.area.slug, a);
      }
      m.set(l, f);
    }
  }
  return [...m.entries()]
    .map(([label, f]) => {
      const top = [...f.areas.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0] ?? null;
      return { label, count: f.count, top: top && top.count >= 2 ? top : null };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Areas with the most places, each with its most common labels. */
function areaMix(views: PlaceView[], type: PlaceType, n: number) {
  const m = new Map<string, { slug: string; name: string; views: PlaceView[] }>();
  for (const v of views) {
    if (!v.area) continue;
    const a = m.get(v.area.slug) ?? { slug: v.area.slug, name: v.area.name, views: [] };
    a.views.push(v);
    m.set(v.area.slug, a);
  }
  return [...m.values()]
    .sort((a, b) => b.views.length - a.views.length || a.name.localeCompare(b.name))
    .slice(0, n)
    .map((a) => ({ slug: a.slug, name: a.name, count: a.views.length, mix: facets(a.views, type).slice(0, 3) }));
}

const areaCount = (views: PlaceView[]) => new Set(views.map((v) => v.area?.slug).filter(Boolean)).size;

/** Places we've written up or photographed. */
const writtenUp = (views: PlaceView[]) => views.filter((v) => v.place.media.length > 0 || !editorialIsEmpty(v.place.editorial));

/** "Ajit Bakery - Online customized cake delivery in …" → "Ajit Bakery". */
function shortName(name: string) {
  const first = name.split(/\s*\|\s*|\s+[–—-]\s+/)[0]?.trim();
  return first && first.length >= 3 ? first : name;
}

const areaHref = (p: TypeThemeProps, slug: string) => `${placeTypePath(p.city.slug, p.type.id)}?area=${slug}`;

/** "229 restaurants across 20 neighbourhoods", or the area's count; null when nothing is listed. */
function countLine(p: TypeThemeProps) {
  const n = p.filtered.length;
  if (!n) return null;
  const noun = n === 1 ? p.type.label.toLowerCase() : p.type.plural.toLowerCase();
  if (p.area) return `${n} ${noun} in ${p.area.name}`;
  const areas = areaCount(p.all);
  return areas > 1 ? `${n} ${noun} across ${areas} neighbourhoods` : `${n} ${noun} in ${p.city.name}`;
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

function Name({ name, className }: { name: string; className?: string }) {
  const short = shortName(name);
  return (
    <span className={cn("min-w-0 font-semibold leading-snug", className)} title={short !== name ? name : undefined}>
      {short}
    </span>
  );
}

/** Rating and price, only when known. */
function Facts({ place, onDark }: { place: Place; onDark?: boolean }) {
  const rating = place.rating != null && place.ratingCount ? place.rating : null;
  const price = priceRangeLabel(place.priceRange);
  if (rating == null && !price) return null;
  return (
    <span className={cn("flex items-center gap-2 text-[13px]", onDark ? "text-white/80" : "text-ink-2")}>
      {rating != null && (
        <span className="inline-flex items-center gap-1">
          <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
          <b>{rating.toFixed(1)}</b>
          <span className={onDark ? "text-white/60" : "text-muted"}>({place.ratingCount!.toLocaleString("en-IN")})</span>
        </span>
      )}
      {price && <span aria-label={`Price range ${place.priceRange} of 4`}>{price}</span>}
    </span>
  );
}

function MustTry({ place, onDark }: { place: Place; onDark?: boolean }) {
  const m = place.editorial?.mustTry[0];
  if (!m) return null;
  return <span className={cn("block truncate text-[13px]", onDark ? "text-white/75" : "text-ink-2")}>Try the {m.name}</span>;
}

function Cover({ place, className }: { place: Place; className?: string }) {
  if (!place.media[0]) return null;
  // Media are our own uploads at /media/<id> (sized on upload), so a plain <img> is fine.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={placeMediaUrl(place.media[0])} alt="" loading="lazy" className={cn("w-full object-cover", className)} />;
}

/** Places with photos or notes, as plain links. Renders nothing when there are none. */
function Picks({ views, citySlug, onTone }: { views: PlaceView[]; citySlug: string; onTone?: boolean }) {
  const picks = writtenUp(views).slice(0, 6);
  if (!picks.length) return null;
  return (
    <section aria-labelledby="ed-picks-h" className="flex flex-col gap-3">
      <h2 id="ed-picks-h" className="font-display text-lg font-medium md:text-xl">
        Written up by {SITE_NAME}
      </h2>
      <ul className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
        {picks.map((v) => (
          <li key={v.place.id} className="w-[240px] shrink-0 md:w-auto">
            <Link
              href={placePath(citySlug, v.place.slug)}
              className={cn("flex h-full flex-col overflow-hidden rounded-2xl border border-line transition-colors hover:border-line-strong", onTone ? "bg-surface" : "bg-tint")}
            >
              <Cover place={v.place} className="aspect-[16/9]" />
              <span className="flex min-w-0 flex-col gap-0.5 p-3.5">
                <Name name={v.place.name} className="truncate text-[15px]" />
                <span className="truncate text-[13px] text-muted">{[labelsOf(v.place, v.place.type)[0], v.area?.name].filter(Boolean).join(" · ")}</span>
                <MustTry place={v.place} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Restaurants: a menu
// ---------------------------------------------------------------------------

const restaurantTheme: PlaceTypeTheme = {
  Hero: (p) => {
    const line = countLine(p);
    const top = facets(p.filtered, "restaurant").slice(0, 3).map((f) => f.label);
    return (
      <header className={cn("rounded-[28px] bg-tone-0", p.isLanding ? "px-6 py-7 md:px-10 md:py-10" : "px-5 py-5 md:px-8 md:py-6")}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className={cn("font-display font-medium leading-[1.05]", p.isLanding ? "text-[32px] md:text-[52px]" : "text-2xl md:text-4xl")}>{p.title}</h1>
            {line && (
              <p className="mt-2 max-w-xl text-[15px] text-ink-2 md:text-lg">
                {line}.
                {p.isLanding && top.length > 1 && <> Most listed: {top.slice(0, -1).join(", ")} and {top[top.length - 1]}.</>}
              </p>
            )}
          </div>
          <span className={cn("hidden shrink-0 place-items-center rounded-full bg-surface text-brand-ink sm:grid", p.isLanding ? "size-16" : "size-12")}>
            <Utensils className={p.isLanding ? "size-7" : "size-5"} aria-hidden />
          </span>
        </div>
      </header>
    );
  },
  Highlights: (p) => {
    const kinds = facets(p.all, "restaurant").slice(0, 8);
    const areas = areaMix(p.all, "restaurant", 4);
    if (!kinds.length && !areas.length) return <Picks views={p.all} citySlug={p.city.slug} />;
    return (
      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {kinds.length > 0 && (
            <section aria-labelledby="rest-kinds-h" className="rounded-[28px] border border-line bg-surface p-5 md:p-7">
              <h2 id="rest-kinds-h" className="font-display text-xl font-medium md:text-2xl">
                On the menu
              </h2>
              <p className="text-[13px] text-muted">Cuisines and kinds of place, from the listings. A place can count under more than one.</p>
              <ul className="mt-4 flex flex-col">
                {kinds.map((f) => (
                  <li key={f.label} className="flex items-baseline gap-2 py-1.5 text-[15px]">
                    <span className="shrink-0 font-semibold">{f.label}</span>
                    <span aria-hidden className="min-w-4 flex-1 translate-y-[-3px] border-b border-dotted border-line-strong" />
                    {f.top && (
                      <Link href={areaHref(p, f.top.slug)} className="shrink-0 truncate text-[13px] text-muted hover:text-ink hover:underline max-sm:hidden">
                        most in {f.top.name}
                      </Link>
                    )}
                    <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{f.count}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {areas.length > 0 && (
            <section aria-labelledby="rest-areas-h" className="flex flex-col gap-3 rounded-[28px] bg-tone-0 p-5 md:p-7">
              <h2 id="rest-areas-h" className="font-display text-xl font-medium md:text-2xl">
                Where to eat
              </h2>
              <ul className="flex flex-col gap-2">
                {areas.map((a) => (
                  <li key={a.slug}>
                    <Link href={areaHref(p, a.slug)} className="group flex items-center gap-3 rounded-2xl bg-surface p-3.5 transition-colors hover:bg-tint">
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[15px] font-semibold">{a.name}</span>
                          <span className="shrink-0 text-[13px] text-muted">{a.count} places</span>
                        </span>
                        {a.mix.length > 0 && <span className="block truncate text-[13px] text-ink-2">{a.mix.map((f) => `${f.label} ${f.count}`).join(" · ")}</span>}
                      </span>
                      <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <Picks views={p.all} citySlug={p.city.slug} />
      </div>
    );
  },
  Card: ({ view, citySlug }) => {
    const { place, area } = view;
    const kinds = labelsOf(place, "restaurant").slice(0, 2);
    const where = [area?.name, place.address].filter(Boolean).join(" · ");
    return (
      <li className="min-w-0">
        <Link
          href={placePath(citySlug, place.slug)}
          className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong"
        >
          <Cover place={place} className="aspect-[16/9]" />
          <span className="flex min-w-0 flex-1 flex-col gap-1 p-3.5 md:p-4">
            {kinds.length > 0 && <span className="truncate text-[12.5px] font-semibold text-brand-ink">{kinds.join(" · ")}</span>}
            <Name name={place.name} className="line-clamp-2 text-[16px]" />
            <Facts place={place} />
            <MustTry place={place} />
            {where && (
              <span className="mt-auto pt-1.5">
                <span className="flex min-w-0 items-center gap-1.5 border-t border-dashed border-line pt-2.5 text-[13px] text-muted">
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{where}</span>
                </span>
              </span>
            )}
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4",
};

// ---------------------------------------------------------------------------
// Cafés: a cosy counter
// ---------------------------------------------------------------------------

const CAFE_ICON: Record<string, LucideIcon> = {
  "Café": Coffee,
  "Coffee Shop": Coffee,
  Bakery: Croissant,
  "Ice Cream Parlor": IceCreamCone,
  "Dessert Shop": Cake,
  "Cupcake Shop": Cake,
  "Tea Room": Leaf,
  "Juice Bar": CupSoda,
  "Donut Shop": Donut,
  "Internet Cafe": Monitor,
};
const cafeIcon = (label: string | undefined) => (label && CAFE_ICON[label]) || Coffee;

const cafeTheme: PlaceTypeTheme = {
  Hero: (p) => {
    const line = countLine(p);
    return (
      <header className={cn("relative overflow-hidden rounded-[28px] bg-tone-2", p.isLanding ? "px-6 py-7 md:px-10 md:py-10" : "px-5 py-5 md:px-8 md:py-6")}>
        <Coffee aria-hidden className="pointer-events-none absolute -bottom-6 -right-4 size-32 text-ink/10 max-sm:hidden md:size-44" strokeWidth={1.25} />
        <div className="relative">
          <h1 className={cn("font-display font-medium leading-[1.05]", p.isLanding ? "text-[32px] md:text-[52px]" : "text-2xl md:text-4xl")}>{p.title}</h1>
          {line && (
            <p className="mt-2 max-w-lg text-[15px] text-ink-2 md:text-lg">
              {line}
              {p.isLanding ? ": cafés, coffee shops, bakeries, tea rooms and dessert counters." : "."}
            </p>
          )}
        </div>
      </header>
    );
  },
  Highlights: (p) => {
    const kinds = facets(p.all, "cafe").slice(0, 6);
    return (
      <div className="flex flex-col gap-6">
        {kinds.length > 1 && (
          <section aria-labelledby="cafe-kinds-h" className="flex flex-col gap-3">
            <h2 id="cafe-kinds-h" className="font-display text-xl font-medium md:text-2xl">
              What&apos;s on the counter
            </h2>
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              {kinds.map((f) => {
                const Icon = cafeIcon(f.label);
                return (
                  <li key={f.label} className="flex flex-col gap-2 rounded-[22px] bg-tone-2 p-3.5">
                    <span className="flex items-center justify-between">
                      <span className="grid size-9 place-items-center rounded-full bg-surface text-brand-ink">
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <span className="font-display text-2xl font-medium tabular-nums">{f.count}</span>
                    </span>
                    <span className="truncate text-[14px] font-semibold">{f.label}</span>
                    {f.top ? (
                      <Link href={areaHref(p, f.top.slug)} className="truncate text-[12.5px] text-ink-2 underline-offset-2 hover:underline">
                        {f.top.count} in {f.top.name}
                      </Link>
                    ) : (
                      <span className="text-[12.5px] text-ink-2">Around the city</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <Picks views={p.all} citySlug={p.city.slug} />
      </div>
    );
  },
  Card: ({ view, citySlug }) => {
    const { place, area } = view;
    const kind = labelsOf(place, "cafe")[0];
    const Icon = cafeIcon(kind);
    const sub = [kind && kind !== "Café" ? kind : null, area?.name].filter(Boolean).join(" · ") || place.address;
    return (
      <li className="min-w-0">
        <Link
          href={placePath(citySlug, place.slug)}
          className="flex h-full flex-col gap-2.5 overflow-hidden rounded-[22px] border border-line bg-surface p-3 transition-colors hover:border-line-strong md:p-3.5"
        >
          {place.media[0] ? (
            <Cover place={place} className="aspect-[4/3] rounded-2xl" />
          ) : (
            <span className="grid size-10 place-items-center rounded-full bg-tone-2 text-brand-ink">
              <Icon className="size-[18px]" aria-hidden />
            </span>
          )}
          <Name name={place.name} className="line-clamp-2 text-[15px]" />
          <Facts place={place} />
          {sub && <span className="mt-auto truncate text-[12.5px] text-muted">{sub}</span>}
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-3",
};

// ---------------------------------------------------------------------------
// Bars: after dark
// ---------------------------------------------------------------------------

/** Dark header for the night types. Light-mode text tokens equal bg-feature, so only white shades inside. */
function NightHero({ p, icon: Icon, kicker, big }: { p: TypeThemeProps & { title: string }; icon: LucideIcon; kicker: string | null; big?: boolean }) {
  const line = countLine(p);
  return (
    <header className={cn("relative overflow-hidden rounded-[28px] bg-feature text-white", p.isLanding ? "px-6 py-8 md:px-10 md:py-12" : "px-5 py-5 md:px-8 md:py-7")}>
      <Icon aria-hidden className="pointer-events-none absolute -right-5 -top-5 size-36 text-white/[0.07] md:size-52" strokeWidth={1.25} />
      <div className="relative">
        <h1 className={cn("font-display font-medium leading-[1.02]", p.isLanding ? (big ? "text-[36px] md:text-[64px]" : "text-[32px] md:text-[52px]") : "text-2xl md:text-4xl")}>
          {p.title}
        </h1>
        {line && <p className="mt-2 max-w-xl text-[15px] text-white/75 md:text-lg">{line}.</p>}
        {p.isLanding && kicker && <p className="mt-4 text-[13px] font-semibold text-brand-soft">{kicker}</p>}
      </div>
    </header>
  );
}

const kindsLine = (views: PlaceView[], type: PlaceType) =>
  facets(views, type)
    .filter((f) => f.count >= 2)
    .slice(0, 4)
    .map((f) => `${f.label} ${f.count}`)
    .join(" · ") || null;

const barTheme: PlaceTypeTheme = {
  Hero: (p) => <NightHero p={p} icon={Wine} kicker={kindsLine(p.all, "bar")} />,
  Highlights: (p) => {
    if (p.all.length < 8) return <Picks views={p.all} citySlug={p.city.slug} />;
    const areas = areaMix(p.all, "bar", 4);
    return (
      <div className="flex flex-col gap-6">
        {areas.length > 1 && (
          <section aria-labelledby="bar-areas-h" className="rounded-[28px] bg-tone-3 p-5 md:p-7">
            <h2 id="bar-areas-h" className="font-display text-xl font-medium md:text-2xl">
              Where the bars are
            </h2>
            <ul className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4">
              {areas.map((a) => (
                <li key={a.slug} className="min-w-0">
                  <Link href={areaHref(p, a.slug)} className="flex h-full flex-col gap-1 rounded-2xl bg-surface p-3.5 transition-colors hover:bg-tint">
                    <span className="font-display text-3xl font-medium tabular-nums">{a.count}</span>
                    <span className="truncate text-[14px] font-semibold">{a.name}</span>
                    {a.mix.length > 0 && <span className="truncate text-[12.5px] text-muted">{a.mix.map((f) => f.label).join(", ")}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Picks views={p.all} citySlug={p.city.slug} />
      </div>
    );
  },
  Card: ({ view, citySlug }) => {
    const { place, area } = view;
    const kind = labelsOf(place, "bar")[0];
    return (
      <li className="min-w-0">
        <Link
          href={placePath(citySlug, place.slug)}
          className="group flex h-full flex-col overflow-hidden rounded-2xl bg-feature text-white transition-colors hover:bg-feature-2"
        >
          <Cover place={place} className="aspect-[16/9] opacity-90" />
          <span className="flex min-w-0 flex-1 flex-col gap-1 p-4">
            <span className="flex items-center justify-between gap-2 text-[12.5px] font-semibold text-brand-soft">
              <span className="truncate">{kind}</span>
              <Wine className="size-4 shrink-0 text-white/40" aria-hidden />
            </span>
            <Name name={place.name} className="line-clamp-2 text-[16px]" />
            <Facts place={place} onDark />
            <MustTry place={place} onDark />
            {(area || place.address) && (
              <span className="mt-auto truncate pt-2 text-[13px] text-white/70">{[area?.name, place.address].filter(Boolean).join(" · ")}</span>
            )}
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3",
};

// ---------------------------------------------------------------------------
// Pubs and breweries: amber beer mats
// ---------------------------------------------------------------------------

function taproomTheme(type: "pub" | "brewery", blurb: string): PlaceTypeTheme {
  return {
    Hero: (p) => {
      const line = countLine(p);
      return (
        <header className={cn("flex items-center gap-5 rounded-[28px] bg-warn-tint", p.isLanding ? "px-6 py-7 md:px-10 md:py-10" : "px-5 py-5 md:px-8 md:py-6")}>
          <span className={cn("grid shrink-0 place-items-center rounded-full border-2 border-dashed border-warn/40 bg-surface text-warn max-sm:hidden", p.isLanding ? "size-20" : "size-14")}>
            <Beer className={p.isLanding ? "size-8" : "size-6"} aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className={cn("font-display font-medium leading-[1.05]", p.isLanding ? "text-[32px] md:text-[52px]" : "text-2xl md:text-4xl")}>{p.title}</h1>
            <p className="mt-2 max-w-xl text-[15px] text-ink-2 md:text-lg">{line ? `${line}. ${p.isLanding ? blurb : ""}` : blurb}</p>
          </div>
        </header>
      );
    },
    Card: ({ view, citySlug }) => {
      const { place, area } = view;
      const kind = labelsOf(place, type)[0];
      return (
        <li className="min-w-0">
          <Link
            href={placePath(citySlug, place.slug)}
            className="flex h-full items-center gap-4 rounded-2xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong"
          >
            {place.media[0] ? (
              <Cover place={place} className="size-16 shrink-0 rounded-full" />
            ) : (
              <span className="grid size-16 shrink-0 place-items-center rounded-full border-2 border-dashed border-warn/40 bg-warn-tint text-warn">
                <Beer className="size-6" aria-hidden />
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Name name={place.name} className="truncate text-[16px]" />
              <span className="truncate text-[13px] text-ink-2">{[kind, area?.name].filter(Boolean).join(" · ") || place.address}</span>
              {(kind || area) && place.address && <span className="truncate text-[13px] text-muted">{place.address}</span>}
              <Facts place={place} />
              <MustTry place={place} />
            </span>
          </Link>
        </li>
      );
    },
    listClassName: "grid grid-cols-1 gap-3 md:grid-cols-2",
  };
}

// ---------------------------------------------------------------------------
// Nightclubs: ticket stubs
// ---------------------------------------------------------------------------

const nightclubTheme: PlaceTypeTheme = {
  Hero: (p) => <NightHero p={p} icon={Music} kicker={p.isLanding ? "Clubs and late-night dance floors" : null} big />,
  Card: ({ view, citySlug }) => {
    const { place, area } = view;
    const kind = labelsOf(place, "nightclub")[0];
    return (
      <li className="min-w-0">
        <Link
          href={placePath(citySlug, place.slug)}
          className="group flex h-full overflow-hidden rounded-2xl bg-feature text-white transition-colors hover:bg-feature-2"
        >
          <span className="flex min-w-0 flex-1 flex-col justify-center gap-1 p-4 md:p-5">
            {kind && <span className="text-[12.5px] font-semibold text-brand-soft">{kind}</span>}
            <Name name={place.name} className="line-clamp-2 font-display text-[22px] font-medium md:text-[26px]" />
            <Facts place={place} onDark />
            {place.address && <span className="truncate text-[13px] text-white/70">{place.address}</span>}
          </span>
          <span className="relative flex w-24 shrink-0 flex-col items-center justify-center gap-1.5 border-l-2 border-dashed border-white/20 px-2 text-center md:w-32">
            <span aria-hidden className="absolute -left-[9px] -top-2 size-4 rounded-full bg-ground" />
            <span aria-hidden className="absolute -bottom-2 -left-[9px] size-4 rounded-full bg-ground" />
            <Music className="size-5 text-white/50" aria-hidden />
            {area && <span className="line-clamp-2 text-[12.5px] font-semibold text-white/80">{area.name}</span>}
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 lg:grid-cols-2",
};

export const eatDrinkThemes: Partial<Record<PlaceType, PlaceTypeTheme>> = {
  restaurant: restaurantTheme,
  cafe: cafeTheme,
  bar: barTheme,
  pub: taproomTheme("pub", "Pubs and beer gardens for a pint with friends."),
  brewery: taproomTheme("brewery", "Breweries and taprooms pouring their own beer."),
  nightclub: nightclubTheme,
};
