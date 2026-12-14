import Link from "next/link";
import { ArrowUpRight, Clapperboard, MapPin } from "lucide-react";
import { editorialIsEmpty, type Place } from "@/contracts/place";
import { distanceKm, type PlaceType } from "@/lib/places";
import { placeMediaUrl, placePath } from "@/lib/seo-places";
import { cn } from "@/lib/utils";
import type { PlaceView } from "@/services/places";
import { OwnRating } from "../place-extras";
import { PlaceTypeIcon } from "../place-ui";
import type { PlaceTypeTheme, TypeThemeProps } from "./types";

/**
 * Culture & sights: museums, art galleries, theatres, cinemas, attractions and temples. These lists
 * are short, so each card carries more and each type gets its own shape:
 * - museums: numbered wall labels,
 * - art galleries: framed works hung salon-style,
 * - theatres: a playbill under a curtain,
 * - cinemas: a marquee and ticket stubs,
 * - attractions: a numbered locator plot and a by-kind index,
 * - temples: quiet arches.
 * Only facts we hold are shown (Foursquare sub-category, area, address; photos, our rating and admin
 * notes when present). Server components, pure functions of props.
 */

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Foursquare leaf labels that only restate the type (shown as nothing). */
const GENERIC = new Set(["temple", "art gallery", "movie theater", "museum", "theater", "theatre", "spiritual center"]);

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** The most specific Foursquare category ("History museum", "Sikh temple", "Zoo"), unless it just repeats the type. */
function subLabel(p: Place): string | null {
  const leaf = p.fsqCategories[0]?.split(">").pop()?.trim();
  return leaf && !GENERIC.has(leaf.toLowerCase()) ? sentence(leaf) : null;
}

const plural = (s: string) => (/s$/i.test(s) ? s : /[^aeiou]y$/i.test(s) ? `${s.slice(0, -1)}ies` : `${s}s`);
const pad = (n: number) => String(n).padStart(2, "0");

/** Distinct sub-labels with counts, most common first. */
function kinds(views: PlaceView[]) {
  const m = new Map<string, PlaceView[]>();
  for (const v of views) {
    const k = subLabel(v.place);
    if (k) m.set(k, [...(m.get(k) ?? []), v]);
  }
  return [...m.entries()].map(([label, places]) => ({ label, places })).sort((a, b) => b.places.length - a.places.length || a.label.localeCompare(b.label));
}

function Cover({ place, className }: { place: Place; className?: string }) {
  const m = place.media[0];
  if (!m) return null;
  // Our own uploads at /media/<id> (sized on upload), as on the places hub.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={placeMediaUrl(m)} alt="" loading="lazy" className={cn("w-full object-cover", className)} />;
}

/** Our rating and the first admin-written "must try", when either exists. */
function Extras({ place, className }: { place: Place; className?: string }) {
  const tip = !editorialIsEmpty(place.editorial) ? place.editorial?.mustTry[0]?.name : null;
  const rated = place.rating != null && !!place.ratingCount;
  if (!tip && !rated) return null;
  return (
    <span className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", className)}>
      {rated && <OwnRating rating={place.rating} count={place.ratingCount} />}
      {tip && <span className="text-[13px] text-ink-2">Look for: {tip}</span>}
    </span>
  );
}

const whereLine = ({ city, area }: TypeThemeProps) => (area ? `${area.name}, ${city.name}` : city.name);

// ---------------------------------------------------------------------------
// Museums: numbered wall labels
// ---------------------------------------------------------------------------

const museum: PlaceTypeTheme = {
  Hero: (p) => (
    <header className="rounded-[28px] bg-tone-2 px-6 py-8 md:px-10 md:py-12">
      <p className="text-sm font-semibold text-ink-2">The collection</p>
      <h1 className="mt-2 max-w-3xl font-display text-[34px] font-medium leading-[1.05] md:text-[56px]">{p.title}</h1>
      <p className="mt-3 max-w-xl text-[15px] text-ink-2 md:text-lg">
        Every museum we list in {whereLine(p)}, catalogued like wall labels: what it is and where to find it.
      </p>
    </header>
  ),
  Card: ({ view, citySlug, index }) => {
    const p = view.place;
    const rows = [
      ["Kind", subLabel(p)],
      ["Area", view.area?.name],
      ["Address", p.address],
    ].filter((r): r is [string, string] => !!r[1]);
    return (
      <li>
        <Link
          href={placePath(citySlug, p.slug)}
          className="group flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-surface transition-colors hover:border-line-strong"
        >
          <Cover place={p} className="aspect-[16/9]" />
          <span className="flex flex-1 flex-col gap-4 p-5 md:p-6">
            <span className="flex items-start justify-between gap-3">
              <span className="font-display text-[44px] font-medium leading-none tabular-nums text-brand md:text-[56px]" aria-hidden>
                {pad(index + 1)}
              </span>
              <ArrowUpRight className="size-5 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
            </span>
            <span className="line-clamp-2 text-[22px] font-semibold leading-tight md:text-2xl">{p.name}</span>
            {rows.length > 0 && (
              <span className="mt-auto flex flex-col border-t border-ink/15 text-[14px]">
                {rows.map(([k, v]) => (
                  <span key={k} className="grid grid-cols-[72px_1fr] gap-3 border-b border-line py-2 last:border-b-0">
                    <span className="text-muted">{k}</span>
                    <span className="min-w-0 text-ink-2">{v}</span>
                  </span>
                ))}
              </span>
            )}
            <Extras place={p} />
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5",
};

// ---------------------------------------------------------------------------
// Art galleries: framed works, hung salon-style (CSS columns)
// ---------------------------------------------------------------------------

const FRAME = ["aspect-[4/5]", "aspect-[5/4]", "aspect-square", "aspect-[4/3]", "aspect-[3/4]"];
/** Canvas colours, cycled so the wall reads as different works. */
const CANVAS = ["bg-surface", "bg-tone-2", "bg-tone-0", "bg-surface", "bg-tint"];

const gallery: PlaceTypeTheme = {
  Hero: (p) => (
    <header className="rounded-[28px] border border-line-strong bg-surface p-2">
      <div className="rounded-[22px] border border-line bg-tone-1 px-6 py-10 text-center md:px-10 md:py-14">
        <h1 className="mx-auto max-w-3xl font-display text-[34px] font-medium leading-[1.05] md:text-[56px]">{p.title}</h1>
        <p className="mx-auto mt-3 max-w-lg text-[15px] text-ink-2 md:text-lg">Galleries and exhibition spaces we list in {whereLine(p)}, each with where to find it.</p>
      </div>
    </header>
  ),
  Card: ({ view, citySlug, index }) => {
    const p = view.place;
    const photo = p.media.length > 0;
    const label = [view.area?.name, subLabel(p)].filter(Boolean).join(" · ");
    return (
      <li className="mb-3 break-inside-avoid md:mb-5">
        <Link href={placePath(citySlug, p.slug)} className="group block">
          <span className="block rounded-2xl bg-tone-1 p-2.5 transition-colors group-hover:bg-tone-3 md:p-3.5">
            <span className={cn("relative flex overflow-hidden rounded-md border border-line", CANVAS[index % CANVAS.length], FRAME[index % FRAME.length])}>
              {photo ? (
                <Cover place={p} className="absolute inset-0 h-full" />
              ) : (
                <span className="flex w-full flex-col justify-between p-3.5 md:p-5">
                  <span className="text-xs font-semibold tabular-nums text-muted" aria-hidden>
                    {pad(index + 1)}
                  </span>
                  <span className="line-clamp-4 break-words font-display text-[20px] font-medium leading-[1.05] md:text-[34px]">{p.name}</span>
                </span>
              )}
            </span>
          </span>
          <span className="mt-2.5 block px-1">
            {photo && <span className="block truncate text-[15px] font-semibold">{p.name}</span>}
            {label && <span className="block text-[13px] font-semibold text-ink-2">{label}</span>}
            {p.address && <span className="line-clamp-2 block text-[13px] text-muted">{p.address}</span>}
            <Extras place={p} className="mt-1" />
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "columns-2 gap-3 md:columns-3 md:gap-5",
};

// ---------------------------------------------------------------------------
// Theatres: a playbill under a curtain
// ---------------------------------------------------------------------------

const theatre: PlaceTypeTheme = {
  Hero: (p) => (
    <header className="overflow-hidden rounded-[28px] bg-[repeating-linear-gradient(90deg,var(--color-tone-1)_0_22px,var(--color-tone-3)_22px_44px)] px-4 py-8 md:px-10 md:py-14">
      <div className="mx-auto max-w-xl rounded-2xl border border-line bg-surface px-6 py-7 text-center md:px-10 md:py-9">
        <h1 className="font-display text-[32px] font-medium leading-[1.05] md:text-[48px]">{p.title}</h1>
        <p className="mt-3 text-[15px] text-ink-2">Stages and performance venues we list in {whereLine(p)}.</p>
        <Link href={`/${p.city.slug}`} className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-semibold text-surface">
          What&apos;s on in {p.city.name}
        </Link>
      </div>
    </header>
  ),
  Card: ({ view, citySlug }) => {
    const p = view.place;
    const kind = subLabel(p);
    return (
      <li className="only:col-span-full">
        <Link
          href={placePath(citySlug, p.slug)}
          className="group block h-full rounded-3xl border border-line-strong bg-surface p-2 transition-colors hover:border-ink/40"
        >
          <Cover place={p} className="aspect-[16/9] rounded-[18px]" />
          <span className="flex flex-col items-center gap-2 rounded-[18px] border-y-4 border-double border-line-strong px-5 py-7 text-center md:py-9">
            {kind && <span className="text-sm font-semibold text-brand-ink">{kind}</span>}
            <span className="line-clamp-2 max-w-xl font-display text-[28px] font-medium leading-tight md:text-[36px]">{p.name}</span>
            {view.area && (
              <span className="inline-flex items-center gap-1 text-[15px] text-ink-2">
                <MapPin className="size-4" aria-hidden /> {view.area.name}
              </span>
            )}
            {p.address && <span className="max-w-md text-[13px] text-muted">{p.address}</span>}
            <Extras place={p} className="justify-center" />
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-4 md:grid-cols-2",
};

// ---------------------------------------------------------------------------
// Cinemas: a marquee and ticket stubs
// ---------------------------------------------------------------------------

function Bulbs() {
  return (
    <div aria-hidden className="flex justify-between px-1">
      {Array.from({ length: 18 }, (_, i) => (
        <span key={i} className={cn("size-1.5 rounded-full bg-spark", i > 11 && "max-md:hidden")} />
      ))}
    </div>
  );
}

const cinema: PlaceTypeTheme = {
  Hero: (p) => (
    <header className="flex flex-col gap-6 rounded-[28px] bg-feature px-6 py-6 text-white md:gap-8 md:px-10 md:py-8">
      <Bulbs />
      <div className="text-center">
        <h1 className="font-display text-[34px] font-medium leading-[1.05] md:text-[56px]">{p.title}</h1>
        <p className="mx-auto mt-3 max-w-lg text-[15px] text-white/75 md:text-lg">Every cinema we list in {whereLine(p)}. For films and shows, see what&apos;s on.</p>
        <Link href={`/${p.city.slug}`} className="mt-5 inline-flex h-10 items-center rounded-full bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/20">
          What&apos;s on in {p.city.name}
        </Link>
      </div>
      <Bulbs />
    </header>
  ),
  /** Chains with more than one cinema in the city, each location linked. */
  Highlights: ({ all, city }) => {
    const byBrand = new Map<string, PlaceView[]>();
    for (const v of all) byBrand.set(v.brand.id, [...(byBrand.get(v.brand.id) ?? []), v]);
    const chains = [...byBrand.values()].filter((vs) => vs.length > 1).sort((a, b) => b.length - a.length);
    if (!chains.length) return null;
    return (
      <section aria-labelledby="chains-h" className="flex flex-col gap-3 rounded-[28px] bg-tone-3 p-5 md:p-6">
        <h2 id="chains-h" className="font-display text-xl font-medium leading-tight md:text-2xl">
          More than one screen in town
        </h2>
        <ul className="flex flex-col gap-3">
          {chains.map((vs) => (
            <li key={vs[0].brand.id} className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-[15px] font-semibold">
                {vs[0].brand.name} <span className="font-normal text-muted">· {vs.length} cinemas</span>
              </span>
              {vs.map((v) => (
                <Link
                  key={v.place.id}
                  href={placePath(city.slug, v.place.slug)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[13px] font-semibold hover:border-ink/30"
                >
                  <MapPin className="size-3.5 text-brand" aria-hidden />
                  {v.area?.name ?? v.place.address ?? v.place.name}
                </Link>
              ))}
            </li>
          ))}
        </ul>
      </section>
    );
  },
  Card: ({ view, citySlug, index }) => {
    const p = view.place;
    return (
      <li>
        <Link
          href={placePath(citySlug, p.slug)}
          className="group flex h-full overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1 p-4 md:p-5">
            <Cover place={p} className="mb-2 aspect-[2/1] rounded-xl" />
            <span className="truncate text-lg font-semibold leading-snug">{p.name}</span>
            {view.area && (
              <span className="inline-flex items-center gap-1 text-[14px] font-semibold text-ink-2">
                <MapPin className="size-3.5 shrink-0 text-brand" aria-hidden /> {view.area.name}
              </span>
            )}
            {p.address && <span className="line-clamp-2 text-[13px] text-muted">{p.address}</span>}
            <Extras place={p} className="mt-1" />
          </span>
          <span aria-hidden className="relative w-0 border-l-2 border-dashed border-line-strong">
            <span className="absolute -left-[9px] -top-2 size-4 rounded-full border border-line bg-ground" />
            <span className="absolute -bottom-2 -left-[9px] size-4 rounded-full border border-line bg-ground" />
          </span>
          <span aria-hidden className="flex w-[72px] shrink-0 flex-col items-center justify-center gap-1.5 bg-tint text-brand-ink md:w-20">
            <Clapperboard className="size-5" />
            <span className="text-[15px] font-bold tabular-nums">{pad(index + 1)}</span>
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4",
};

// ---------------------------------------------------------------------------
// Attractions: numbered locator plot and a by-kind index
// ---------------------------------------------------------------------------

/** A plain dot plot of where the places are (no basemap), numbered like the list. */
function LocatorPlot({ views }: { views: PlaceView[] }) {
  const pts = views.map((v) => ({ lat: v.place.lat, lng: v.place.lng }));
  const lats = pts.map((q) => q.lat);
  const lngs = pts.map((q) => q.lng);
  const [s, n, w, e] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  if (n - s < 0.005 && e - w < 0.005) return null;
  const k = Math.cos(((s + n) / 2) * (Math.PI / 180));
  const spanX = Math.max((e - w) * k, 0.01);
  const spanY = Math.max(n - s, 0.01);
  const W = 100;
  const H = Math.min(120, Math.max(60, (W * spanY) / spanX));
  const P = 9;
  const x = (lng: number) => P + ((lng - w) * k * (W - 2 * P)) / spanX;
  const y = (lat: number) => P + ((n - lat) * (H - 2 * P)) / spanY;
  const km = Math.round(distanceKm({ lat: (s + n) / 2, lng: w }, { lat: (s + n) / 2, lng: e }));
  return (
    <figure className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-2xl border border-line bg-surface" role="img" aria-label={`Where the ${views.length} places are, relative to each other; numbers match the list`}>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={`v${f}`} x1={W * f} x2={W * f} y1={0} y2={H} className="stroke-line" strokeWidth={0.3} />
        ))}
        {[0.33, 0.66].map((f) => (
          <line key={`h${f}`} x1={0} x2={W} y1={H * f} y2={H * f} className="stroke-line" strokeWidth={0.3} />
        ))}
        <text x={W - 4} y={7} textAnchor="end" className="fill-muted text-[4px] font-semibold">
          N ↑
        </text>
        {views.map((v, i) => (
          <g key={v.place.id}>
            <circle cx={x(v.place.lng)} cy={y(v.place.lat)} r={3.4} className="fill-ink stroke-surface" strokeWidth={0.6} />
            <text x={x(v.place.lng)} y={y(v.place.lat) + 1.3} textAnchor="middle" className="fill-surface text-[3.4px] font-bold">
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
      {km > 0 && <figcaption className="text-[13px] text-muted">About {km} km from the westernmost to the easternmost. Numbers match the list below.</figcaption>}
    </figure>
  );
}

const attraction: PlaceTypeTheme = {
  Hero: (p) => {
    const ks = kinds(p.filtered).slice(0, 3).map((k) => plural(k.label).toLowerCase());
    return (
      <header className="rounded-[28px] bg-tone-0 px-6 py-8 md:px-10 md:py-12">
        <h1 className="max-w-3xl font-display text-[34px] font-medium leading-[1.05] md:text-[56px]">{p.title}</h1>
        <p className="mt-3 max-w-xl text-[15px] text-ink-2 md:text-lg">
          {ks.length
            ? `${sentence(ks.length > 1 ? `${ks.slice(0, -1).join(", ")} and ${ks[ks.length - 1]}` : ks[0])}${kinds(p.filtered).length > ks.length ? ", and more" : ""}: the sights we list in ${whereLine(p)}.`
            : `The sights we list in ${whereLine(p)}.`}
        </p>
      </header>
    );
  },
  Highlights: ({ all, city }) => {
    const ks = kinds(all);
    const shown = all.slice(0, 60);
    const order = new Map(shown.map((v, i) => [v.place.id, i + 1]));
    const plot = shown.length >= 3;
    if (!plot && ks.length < 2) return null;
    return (
      <section aria-labelledby="sights-h" className="grid gap-5 rounded-[28px] bg-tint p-5 md:grid-cols-[1.1fr_1fr] md:gap-8 md:p-8">
        <div className="flex flex-col gap-3">
          <h2 id="sights-h" className="font-display text-xl font-medium leading-tight md:text-[28px]">
            Sights by kind
          </h2>
          {ks.length > 0 ? (
            <ul className="flex flex-col divide-y divide-line">
              {ks.map((k) => (
                <li key={k.label} className="flex flex-col gap-1.5 py-3 first:pt-0">
                  <p className="text-[15px] font-semibold">
                    {plural(k.label)} <span className="font-normal text-muted">{k.places.length}</span>
                  </p>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {k.places.map((v) => (
                      <li key={v.place.id}>
                        <Link href={placePath(city.slug, v.place.slug)} className="inline-flex items-baseline gap-1.5 text-[14px] text-ink-2 underline-offset-2 hover:text-ink hover:underline">
                          {order.has(v.place.id) && <span className="text-xs font-bold tabular-nums text-brand">{order.get(v.place.id)}</span>}
                          {v.place.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {plot && <LocatorPlot views={shown} />}
      </section>
    );
  },
  Card: ({ view, citySlug, index }) => {
    const p = view.place;
    const kind = subLabel(p);
    const sub = [view.area?.name, p.address].filter(Boolean).join(" · ");
    return (
      <li>
        <Link
          href={placePath(citySlug, p.slug)}
          className="group flex h-full items-start gap-3.5 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong"
        >
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-[15px] font-bold tabular-nums text-surface">
            {index + 1}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 truncate text-[16px] font-semibold leading-snug">{p.name}</span>
              {kind && <span className="rounded-full bg-tone-0 px-2 py-0.5 text-xs font-semibold text-ink-2">{kind}</span>}
            </span>
            {sub && <span className="line-clamp-2 text-[13px] text-muted">{sub}</span>}
            <Extras place={p} />
          </span>
          {p.media[0] && <Cover place={p} className="size-16 shrink-0 rounded-xl" />}
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-x-5",
};

// ---------------------------------------------------------------------------
// Temples: quiet arches
// ---------------------------------------------------------------------------

const temple: PlaceTypeTheme = {
  Hero: (p) => {
    const ks = kinds(p.filtered);
    return (
      <header className="flex flex-col items-center rounded-[28px] border border-line bg-surface px-6 py-10 text-center md:py-16">
        <span aria-hidden className="h-12 w-9 rounded-t-full border-2 border-b-0 border-brand/40" />
        <span aria-hidden className="mb-5 h-px w-24 bg-line-strong" />
        <h1 className="max-w-3xl font-display text-[32px] font-medium leading-[1.1] md:text-[48px]">{p.title}</h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink-2 md:text-lg">Places of worship we list in {whereLine(p)}, and where to find each one.</p>
        {ks.length > 0 && (
          <p className="mt-4 text-[13px] text-muted">
            Including{" "}
            {ks.map((k, i) => (
              <span key={k.label}>
                {i > 0 && (i === ks.length - 1 ? " and " : ", ")}
                {k.places.length} {k.places.length === 1 ? k.label : plural(k.label)}
              </span>
            ))}
          </p>
        )}
      </header>
    );
  },
  Card: ({ view, citySlug }) => {
    const p = view.place;
    const meta = [subLabel(p), view.area?.name].filter(Boolean).join(" · ");
    return (
      <li>
        <Link
          href={placePath(citySlug, p.slug)}
          className="group flex h-full items-center gap-4 rounded-3xl border border-line bg-surface p-4 transition-colors hover:border-line-strong md:gap-5 md:p-5"
        >
          <span className="relative grid h-[68px] w-[52px] shrink-0 place-items-center overflow-hidden rounded-b-lg rounded-t-full bg-tone-0 text-brand">
            {p.media[0] ? <Cover place={p} className="absolute inset-0 h-full" /> : <PlaceTypeIcon type="temple" className="mt-2 size-5" />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="line-clamp-2 text-[17px] font-medium leading-snug">{p.name}</span>
            {meta && <span className="text-[13px] text-ink-2">{meta}</span>}
            {p.address && <span className="truncate text-[13px] text-muted">{p.address}</span>}
            <Extras place={p} className="mt-1" />
          </span>
        </Link>
      </li>
    );
  },
  listClassName: "grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4",
};

export const cultureThemes: Partial<Record<PlaceType, PlaceTypeTheme>> = { museum, gallery, theatre, cinema, attraction, temple };
