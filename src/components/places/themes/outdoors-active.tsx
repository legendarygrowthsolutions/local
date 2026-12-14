import Link from "next/link";
import { ArrowUp, ArrowUpRight, CalendarCheck, ChevronRight, Dumbbell, ShoppingBag, Star, Trees, Trophy, Waves } from "lucide-react";
import { editorialIsEmpty, type Place } from "@/contracts";
import { placeTypePath, type PlaceType } from "@/lib/places";
import { placeMediaUrl, placePath } from "@/lib/seo-places";
import { cn, SITE_NAME } from "@/lib/utils";
import type { PlaceView } from "@/services/places";
import type { PlaceTypeTheme, TypeThemeProps } from "./types";

/**
 * Outdoors & active: parks, lakes, gyms, sports venues and malls. Each type has its own look, built
 * only from what the data holds today (name, area, address, Foursquare sub-categories, lat/lng,
 * bookable venue) plus photos, ratings and editorial when a place has them. Server components.
 */

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------

/** The Foursquare root each type's useful sub-category sits under. */
const FSQ_ROOT: Partial<Record<PlaceType, string>> = {
  park: "Landmarks and Outdoors",
  lake: "Landmarks and Outdoors",
  gym: "Sports and Recreation",
  sports: "Sports and Recreation",
  mall: "Retail",
};

/** Leaves that only repeat the type (or are too broad to be useful). */
const PLAIN_LEAF = new Set(["gym", "gym and studio", "park", "lake", "shopping mall", "sports and recreation", "landmarks and outdoors", "retail"]);

/**
 * The most specific Foursquare sub-category of a place within its type's root, e.g. "Yoga Studio",
 * "Playground", "Swimming Pool". Null when the data has nothing more specific than the type itself.
 */
function subKind(place: Place, type: PlaceType): string | null {
  const root = FSQ_ROOT[type];
  let best: string[] | null = null;
  for (const label of place.fsqCategories) {
    const parts = label.split(">").map((s) => s.trim()).filter(Boolean);
    if (root && parts[0] !== root) continue;
    if (!best || parts.length > best.length) best = parts;
  }
  const leaf = best?.[best.length - 1];
  return leaf && !PLAIN_LEAF.has(leaf.toLowerCase()) ? leaf : null;
}

/** Sentence case for a Foursquare leaf in running text ("Cycle Studio" → "Cycle studio"). */
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

function countBy<T>(items: T[], key: (t: T) => string | null): { key: string; count: number }[] {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].map(([k, count]) => ({ key: k, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

const areaCount = (views: PlaceView[]) => new Set(views.map((v) => v.area?.slug).filter(Boolean)).size;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const areaHref = (p: TypeThemeProps, slug: string) => `${placeTypePath(p.city.slug, p.type.id)}?area=${slug}`;
/** "N places across M areas" for the hero, about whatever is in view. */
function spread(p: TypeThemeProps, one: string, many: string) {
  const n = p.filtered.length;
  if (!n) return null;
  const a = areaCount(p.filtered);
  return `${plural(n, one, many)}${p.area ? "" : a > 1 ? ` across ${a} areas` : ""}`;
}

// ---------------------------------------------------------------------------
// Shared small parts
// ---------------------------------------------------------------------------

/** Our blended rating, only when there is one. */
function MiniRating({ place, className }: { place: Place; className?: string }) {
  if (place.rating == null || !place.ratingCount) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[13px] font-semibold", className)}>
      <Star className="size-3.5 fill-current" aria-hidden />
      {place.rating.toFixed(1)}
      <span className="sr-only"> out of 5 from {plural(place.ratingCount, "rating", "ratings")}</span>
    </span>
  );
}

/** Cover photo when the place has one. */
function Cover({ place, className }: { place: Place; className?: string }) {
  if (!place.media[0]) return null;
  // Media are our own uploads at /media/<id>, sized on upload.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={placeMediaUrl(place.media[0])} alt="" loading="lazy" className={cn("object-cover", className)} />;
}

const hasPicks = (p: TypeThemeProps) => p.all.some((v) => !editorialIsEmpty(v.place.editorial));

/** Places of this type we've written up (editorial content), if any. */
function EditorialPicks({ p, tone }: { p: TypeThemeProps; tone: string }) {
  const picks = p.all.filter((v) => !editorialIsEmpty(v.place.editorial)).slice(0, 6);
  if (!picks.length) return null;
  return (
    <section aria-labelledby="oa-picks-h" className="flex flex-col gap-3">
      <h2 id="oa-picks-h" className="font-display text-xl font-medium md:text-2xl">
        Written up by {SITE_NAME}
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {picks.map((v) => {
          const lead = v.place.editorial?.mustTry[0]?.name ?? v.place.editorial?.notes?.trim().split(/\n/)[0] ?? null;
          return (
            <li key={v.place.id}>
              <Link href={placePath(p.city.slug, v.place.slug)} className={cn("flex h-full flex-col gap-1 rounded-2xl p-4 transition-colors hover:bg-surface", tone)}>
                <span className="truncate text-[15px] font-semibold">{v.place.name}</span>
                {v.area && <span className="text-[13px] text-ink-2">{v.area.name}</span>}
                {lead && <span className="line-clamp-2 text-[13px] text-muted">{lead}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Parks: airy, green
// ---------------------------------------------------------------------------

const parkTheme: PlaceTypeTheme = {
  Hero: (p) => {
    const line = spread(p, "green space", "green spaces");
    return (
      <header className="relative overflow-hidden rounded-[28px] bg-free-tint px-6 py-8 md:px-10 md:py-12">
        <Trees className="pointer-events-none absolute -bottom-6 -right-4 size-40 text-free opacity-15 md:size-56" strokeWidth={1.2} aria-hidden />
        <span className="grid size-11 place-items-center rounded-full bg-surface text-free">
          <Trees className="size-5" aria-hidden />
        </span>
        <h1 className="relative mt-4 max-w-2xl font-display text-[32px] font-medium leading-[1.05] md:text-[52px]">{p.title}</h1>
        {line && <p className="relative mt-2 text-[15px] text-ink-2 md:text-lg">{line}: parks, gardens and open grounds.</p>}
      </header>
    );
  },
  Highlights: (p) => {
    const kinds = countBy(p.all, (v) => subKind(v.place, "park") ?? "Park");
    if (kinds.length < 2 && !hasPicks(p)) return null;
    return (
      <div className="flex flex-col gap-6">
        {kinds.length > 1 && (
          <ul className="grid grid-cols-3 gap-2 md:max-w-xl" aria-label="Kinds of green space">
            {kinds.slice(0, 3).map((k) => (
              <li key={k.key} className="rounded-2xl border border-line bg-surface px-3 py-3 md:px-4">
                <span className="block font-display text-2xl font-medium text-free md:text-3xl">{k.count}</span>
                <span className="block text-[13px] leading-snug text-ink-2">{k.count === 1 ? k.key : `${k.key}s`}</span>
              </li>
            ))}
          </ul>
        )}
        <EditorialPicks p={p} tone="bg-free-tint" />
      </div>
    );
  },
  Card: ({ view, citySlug }) => {
    const { place } = view;
    const kind = subKind(place, "park");
    return (
      <li>
        <Link href={placePath(citySlug, place.slug)} className="group flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-surface transition-colors hover:border-free/40">
          <Cover place={place} className="aspect-[16/9] w-full" />
          <span className="flex flex-1 items-center gap-3.5 p-4 sm:flex-col sm:items-stretch sm:gap-3">
            <span className="flex shrink-0 items-start justify-between gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-free-tint text-free">
                <Trees className="size-[18px]" aria-hidden />
              </span>
              <MiniRating place={place} className="text-free max-sm:hidden" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-semibold leading-snug">{place.name}</span>
              <span className="block truncate text-[13px] text-ink-2">{[kind ?? "Park", view.area?.name].filter(Boolean).join(" · ")}</span>
              {place.address && <span className="block truncate text-[13px] text-muted">{place.address}</span>}
            </span>
            <MiniRating place={place} className="text-free sm:hidden" />
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4",
};

// ---------------------------------------------------------------------------
// Lakes: few, so a north-to-south sketch map and roomy rows with coordinates
// ---------------------------------------------------------------------------

const coord = (lat: number, lng: number) => `${Math.abs(lat).toFixed(3)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lng).toFixed(3)}° ${lng >= 0 ? "E" : "W"}`;

/** Lakes plotted by their real lat/lng (north up), listed north to south. */
function LakeSketch({ p }: { p: TypeThemeProps }) {
  const lakes = [...p.all].sort((a, b) => b.place.lat - a.place.lat);
  if (lakes.length < 2) return null;
  const lats = lakes.map((v) => v.place.lat);
  const lngs = lakes.map((v) => v.place.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const pos = (v: PlaceView) => ({
    x: maxLng === minLng ? 30 : 6 + ((v.place.lng - minLng) / (maxLng - minLng)) * 50,
    y: maxLat === minLat ? 50 : 12 + ((maxLat - v.place.lat) / (maxLat - minLat)) * 76,
  });
  return (
    <section aria-labelledby="oa-lakes-h" className="flex flex-col gap-3 rounded-[28px] bg-tone-1 p-5 md:flex-row md:gap-8 md:p-8">
      <div className="md:w-64 md:shrink-0">
        <h2 id="oa-lakes-h" className="font-display text-xl font-medium md:text-2xl">
          North to south
        </h2>
        <p className="text-sm text-ink-2">Where each lake sits in {p.city.name}, plotted from its coordinates.</p>
      </div>
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-line bg-surface sm:aspect-[16/9]">
        <span className="absolute left-3 top-3 inline-flex items-center gap-1 text-xs font-semibold text-muted">
          <ArrowUp className="size-3.5" aria-hidden /> N
        </span>
        <ol className="absolute inset-0">
          {lakes.map((v) => {
            const { x, y } = pos(v);
            return (
              <li key={v.place.id} className="absolute" style={{ left: `${x}%`, top: `${y}%` }}>
                <Link
                  href={placePath(p.city.slug, v.place.slug)}
                  className="group absolute left-0 flex -translate-x-[7px] -translate-y-1/2 items-center gap-1.5 whitespace-nowrap"
                >
                  <span className="size-3.5 shrink-0 rounded-full bg-brand ring-4 ring-surface" />
                  <span className="max-w-[10rem] truncate rounded-full bg-surface/90 px-1.5 py-0.5 text-[13px] font-semibold group-hover:underline md:max-w-[16rem]">{v.place.name}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

const lakeTheme: PlaceTypeTheme = {
  Hero: (p) => {
    const line = spread(p, "lake", "lakes");
    return (
      <header className="relative overflow-hidden rounded-[28px] bg-feature px-6 py-8 text-white md:px-10 md:py-12">
        <svg aria-hidden viewBox="0 0 400 120" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full text-white/10 md:h-32">
          {[30, 60, 90].map((y) => (
            <path key={y} d={`M0 ${y} Q 50 ${y - 12} 100 ${y} T 200 ${y} T 300 ${y} T 400 ${y}`} fill="none" stroke="currentColor" strokeWidth="2" />
          ))}
        </svg>
        <Waves className="size-7 text-white/70" aria-hidden />
        <h1 className="relative mt-4 max-w-2xl font-display text-[32px] font-medium leading-[1.05] md:text-[52px]">{p.title}</h1>
        {line && <p className="relative mt-2 text-[15px] text-white/75 md:text-lg">{line}</p>}
      </header>
    );
  },
  Highlights: (p) => (
    <div className="flex flex-col gap-6">
      <LakeSketch p={p} />
      <EditorialPicks p={p} tone="bg-tone-1" />
    </div>
  ),
  Card: ({ view, citySlug }) => {
    const { place } = view;
    const kind = subKind(place, "lake");
    return (
      <li>
        <Link href={placePath(citySlug, place.slug)} className="group flex items-center gap-4 rounded-3xl border border-line bg-surface p-4 transition-colors hover:border-line-strong md:gap-6 md:p-5">
          {place.media[0] ? (
            <Cover place={place} className="size-20 shrink-0 rounded-2xl md:size-24" />
          ) : (
            <span className="grid size-14 shrink-0 place-items-center rounded-full bg-tone-1 text-brand md:size-16">
              <Waves className="size-6" aria-hidden />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-xl font-medium leading-tight md:text-2xl">{place.name}</span>
            <span className="block truncate text-[13px] text-ink-2">{[view.area?.name, kind, place.address].filter(Boolean).join(" · ") || "Lake"}</span>
            <span className="mt-1 block text-xs tabular-nums text-muted">{coord(place.lat, place.lng)}</span>
          </span>
          <MiniRating place={place} className="text-ink-2" />
          <ChevronRight className="size-5 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 md:grid-cols-2",
};

// ---------------------------------------------------------------------------
// Gyms: bold, compact, broken down by discipline
// ---------------------------------------------------------------------------

const gymTheme: PlaceTypeTheme = {
  Hero: (p) => {
    const n = p.filtered.length;
    const a = areaCount(p.filtered);
    return (
      <header className="flex items-end justify-between gap-4 rounded-[28px] bg-feature px-6 py-7 text-white md:px-10 md:py-10">
        <div className="min-w-0">
          <Dumbbell className="size-7 text-brand-soft" aria-hidden />
          <h1 className="mt-3 font-display text-[30px] font-medium leading-[1.05] md:text-[48px]">{p.title}</h1>
          {!p.area && a > 1 && <p className="mt-2 text-[15px] text-white/75">Spread over {a} areas</p>}
        </div>
        {n > 0 && (
          <p className="shrink-0 text-right">
            <span className="block font-display text-5xl font-medium leading-none text-brand-soft md:text-7xl">{n}</span>
            <span className="text-[13px] text-white/70">{n === 1 ? "place" : "places"}</span>
          </p>
        )}
      </header>
    );
  },
  Highlights: (p) => {
    const kinds = countBy(p.all, (v) => subKind(v.place, "gym") ?? "Gym");
    const max = kinds[0]?.count ?? 1;
    if (kinds.length < 2 && !hasPicks(p)) return null;
    return (
      <div className="flex flex-col gap-6">
        {kinds.length > 1 && (
            <section aria-labelledby="oa-gym-kinds-h" className="rounded-[28px] border border-line bg-surface p-5">
              <h2 id="oa-gym-kinds-h" className="font-display text-xl font-medium">
                By discipline
              </h2>
              <ul className="mt-3 grid grid-cols-1 gap-x-10 gap-y-2.5 md:grid-cols-2">
                {kinds.slice(0, 6).map((k) => (
                  <li key={k.key} className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-3 text-[13px]">
                    <span className="truncate font-semibold">{k.key === "Gym" ? "Gyms" : sentence(k.key)}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-field">
                      <span className="block h-full rounded-full bg-spark" style={{ width: `${Math.max(4, (k.count / max) * 100)}%` }} />
                    </span>
                    <span className="text-right font-semibold tabular-nums text-ink-2">{k.count}</span>
                  </li>
                ))}
              </ul>
            </section>
        )}
        <EditorialPicks p={p} tone="bg-tone-2" />
      </div>
    );
  },
  Card: ({ view, citySlug }) => {
    const { place } = view;
    const kind = subKind(place, "gym");
    return (
      <li>
        <Link href={placePath(citySlug, place.slug)} className="group flex h-full items-stretch gap-3 overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong">
          <span className="w-1.5 shrink-0 bg-spark" aria-hidden />
          <span className="min-w-0 flex-1 py-3 pr-2">
            <span className="block truncate text-[15px] font-bold leading-snug">{place.name}</span>
            <span className="block truncate text-[13px] text-muted">{view.area?.name ?? place.address ?? "Gym"}</span>
          </span>
          <span className="flex shrink-0 flex-col items-end justify-center gap-1 py-3 pr-3">
            {kind && <span className="rounded-full bg-tint px-2.5 py-0.5 text-xs font-semibold text-brand-ink">{sentence(kind)}</span>}
            <MiniRating place={place} className="text-ink-2" />
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3",
};

// ---------------------------------------------------------------------------
// Sports venues: bookable venues first
// ---------------------------------------------------------------------------

const sportsTheme: PlaceTypeTheme = {
  Hero: (p) => {
    const line = spread(p, "venue", "venues");
    const bookable = p.filtered.filter((v) => v.place.venueId).length;
    return (
      <header className="relative overflow-hidden rounded-[28px] bg-tone-2 px-6 py-8 md:px-10 md:py-12">
        <Trophy className="pointer-events-none absolute -right-4 -top-4 size-36 text-brand opacity-10 md:size-48" strokeWidth={1.2} aria-hidden />
        <span className="grid size-11 place-items-center rounded-full bg-surface text-brand">
          <Trophy className="size-5" aria-hidden />
        </span>
        <h1 className="relative mt-4 max-w-2xl font-display text-[32px] font-medium leading-[1.05] md:text-[52px]">{p.title}</h1>
        {line && (
          <p className="relative mt-2 text-[15px] text-ink-2 md:text-lg">
            {line}
            {bookable > 0 && `, ${bookable} bookable on ${SITE_NAME}`}
          </p>
        )}
      </header>
    );
  },
  Highlights: (p) => {
    const bookable = p.all.filter((v) => v.place.venueId).slice(0, 6);
    const kinds = countBy(p.all, (v) => subKind(v.place, "sports"));
    if (!bookable.length && kinds.length < 2 && !hasPicks(p)) return null;
    return (
      <div className="flex flex-col gap-6">
        {bookable.length > 0 && (
          <section aria-labelledby="oa-book-h" className="flex flex-col gap-4 rounded-[28px] bg-feature p-5 text-white md:p-8">
            <div>
              <h2 id="oa-book-h" className="font-display text-2xl font-medium md:text-[32px]">
                Book a slot on {SITE_NAME}
              </h2>
              <p className="text-sm text-white/75">See open courts and times on the venue page.</p>
            </div>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {bookable.map((v) => (
                <li key={v.place.id}>
                  <Link href={placePath(p.city.slug, v.place.slug)} className="flex items-center gap-3 rounded-2xl bg-white/10 p-3.5 hover:bg-white/15">
                    <CalendarCheck className="size-5 shrink-0 text-brand-soft" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{v.place.name}</span>
                      {v.area && <span className="block truncate text-[13px] text-white/70">{v.area.name}</span>}
                    </span>
                    <ArrowUpRight className="size-4 shrink-0 text-white/60" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {kinds.length > 1 && (
          <ul className="flex flex-wrap gap-2" aria-label="Kinds of venue">
            {kinds.slice(0, 8).map((k) => (
              <li key={k.key} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-tone-2 px-3.5 text-[13px] font-semibold">
                {sentence(k.key)} <span className="text-muted">{k.count}</span>
              </li>
            ))}
          </ul>
        )}
        <EditorialPicks p={p} tone="bg-tone-2" />
      </div>
    );
  },
  Card: ({ view, citySlug }) => {
    const { place } = view;
    const kind = subKind(place, "sports");
    const bookable = !!place.venueId;
    return (
      <li>
        <Link
          href={placePath(citySlug, place.slug)}
          className={cn(
            "group flex h-full items-center gap-3.5 rounded-2xl border bg-surface p-3.5 transition-colors",
            bookable ? "border-brand/40 hover:border-brand" : "border-line hover:border-line-strong",
          )}
        >
          <span className={cn("grid size-12 shrink-0 place-items-center rounded-xl", bookable ? "bg-brand text-on-brand" : "bg-tone-2 text-brand")}>
            {bookable ? <CalendarCheck className="size-5" aria-hidden /> : <Trophy className="size-5" aria-hidden />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold leading-snug">{place.name}</span>
            <span className="block truncate text-[13px] text-muted">{[kind, view.area?.name].filter(Boolean).join(" · ") || place.address || "Sports venue"}</span>
            {bookable && <span className="mt-1 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-ink">Book on {SITE_NAME}</span>}
          </span>
          <MiniRating place={place} className="text-ink-2" />
          <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-x-5",
};

// ---------------------------------------------------------------------------
// Malls: a directory board
// ---------------------------------------------------------------------------

const mallTheme: PlaceTypeTheme = {
  Hero: (p) => {
    const line = spread(p, "mall", "malls");
    return (
      <header className="rounded-[28px] bg-tone-3 px-6 py-8 md:px-10 md:py-12">
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-ink-2">
          <ShoppingBag className="size-4" aria-hidden /> Directory
        </p>
        <h1 className="mt-3 max-w-2xl font-display text-[32px] font-medium leading-[1.05] md:text-[52px]">{p.title}</h1>
        {line && <p className="mt-2 text-[15px] text-ink-2 md:text-lg">{line}</p>}
      </header>
    );
  },
  Highlights: (p) => {
    const byArea = new Map<string, { slug: string; name: string; malls: PlaceView[] }>();
    for (const v of p.all) {
      if (!v.area) continue;
      const e = byArea.get(v.area.slug) ?? { slug: v.area.slug, name: v.area.name, malls: [] };
      e.malls.push(v);
      byArea.set(v.area.slug, e);
    }
    const groups = [...byArea.values()].sort((a, b) => b.malls.length - a.malls.length || a.name.localeCompare(b.name)).slice(0, 8);
    if (groups.length < 2 && !hasPicks(p)) return null;
    return (
      <div className="flex flex-col gap-6">
        {groups.length > 1 && (
          <section aria-labelledby="oa-mall-board-h" className="rounded-[28px] bg-feature p-5 text-white md:p-8">
            <h2 id="oa-mall-board-h" className="font-display text-xl font-medium md:text-2xl">
              By area
            </h2>
            <dl className="mt-4 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
              {groups.map((g) => (
                <div key={g.slug} className="flex gap-4 border-t border-white/15 py-3">
                  <dt className="w-28 shrink-0">
                    <Link href={areaHref(p, g.slug)} className="text-[13px] font-semibold text-brand-soft hover:underline">
                      {g.name}
                    </Link>
                  </dt>
                  <dd className="min-w-0 flex-1">
                    <ul className="flex flex-col gap-1">
                      {g.malls.map((v) => (
                        <li key={v.place.id} className="truncate">
                          <Link href={placePath(p.city.slug, v.place.slug)} className="text-[15px] hover:underline">
                            {v.place.name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <EditorialPicks p={p} tone="bg-tone-3" />
      </div>
    );
  },
  Card: ({ view, citySlug }) => {
    const { place } = view;
    const initial = place.name.trim().charAt(0).toUpperCase() || "#";
    return (
      <li className="border-b border-line last:border-b-0 md:[&:nth-last-child(2):nth-child(odd)]:border-b-0">
        <Link href={placePath(citySlug, place.slug)} className="group flex items-center gap-4 px-1 py-3.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-tone-3 font-display text-lg font-medium text-ink" aria-hidden>
            {initial}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold leading-snug group-hover:underline">{place.name}</span>
            {place.address && <span className="block truncate text-[13px] text-muted">{place.address}</span>}
          </span>
          <MiniRating place={place} className="text-ink-2" />
          {view.area && <span className="max-w-[40%] shrink-0 truncate text-[13px] font-semibold text-ink-2">{view.area.name}</span>}
        </Link>
      </li>
    );
  },
  listClassName: "mx-5 grid grid-cols-1 rounded-[28px] border border-line bg-surface px-4 md:mx-0 md:grid-cols-2 md:gap-x-8 md:px-6",
};

export const outdoorsActiveThemes: Partial<Record<PlaceType, PlaceTypeTheme>> = {
  park: parkTheme,
  lake: lakeTheme,
  gym: gymTheme,
  sports: sportsTheme,
  mall: mallTheme,
};
