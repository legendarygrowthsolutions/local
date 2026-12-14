import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, BedDouble, BedSingle, Building2, Coffee, Globe, House, MapPin, Mic, PartyPopper, Phone, Star, TreePalm,
  type LucideIcon,
} from "lucide-react";
import { editorialIsEmpty } from "@/contracts/place";
import type { PlaceType } from "@/lib/places";
import { placeTypePath } from "@/lib/places";
import { placeMediaUrl, placePath, websiteUrl } from "@/lib/seo-places";
import { cn, SITE_NAME } from "@/lib/utils";
import type { PlaceView } from "@/services/places";
import type { PlaceTypeTheme, TypeThemeProps } from "./types";

/**
 * Stay & celebrate: hotels (a hospitality directory where the neighbourhood leads) and banquet halls /
 * event spaces (a short, curated "plan your occasion" list with a note for hosts). Everything shown
 * comes from the record: Foursquare category labels for sub-types, area, address, phone, website, and
 * photos / ratings / editorial only when present.
 */

// ---------------------------------------------------------------------------
// Sub-types from Foursquare labels
// ---------------------------------------------------------------------------

/** Leaf of each raw label, lower-cased: "Travel and Transportation > Lodging > Hotel" → "hotel". */
const leaves = (p: PlaceView) => p.place.fsqCategories.map((c) => c.split(">").pop()!.trim().toLowerCase());

interface SubType {
  id: string;
  label: string;
  plural: string;
  icon: LucideIcon;
}

// Most specific first: a "Lodge, Resort" is a resort; a "Lodge, Hotel" is a hotel.
const STAY_KINDS: (SubType & { match: string })[] = [
  { id: "resort", match: "resort", label: "Resort", plural: "Resorts", icon: TreePalm },
  { id: "hostel", match: "hostel", label: "Hostel", plural: "Hostels", icon: BedSingle },
  { id: "bnb", match: "bed and breakfast", label: "Bed & breakfast", plural: "B&Bs", icon: Coffee },
  { id: "hotel", match: "hotel", label: "Hotel", plural: "Hotels", icon: BedDouble },
  { id: "lodge", match: "lodge", label: "Lodge", plural: "Lodges", icon: House },
];
const STAY_FALLBACK: SubType = { id: "stay", label: "Place to stay", plural: "Other stays", icon: BedDouble };

function stayKind(v: PlaceView): SubType {
  const l = leaves(v);
  return STAY_KINDS.find((k) => l.includes(k.match)) ?? STAY_FALLBACK;
}

/** Also listed as a restaurant / cafe / bar on Foursquare. */
const hasDining = (v: PlaceView) => v.place.fsqCategories.some((c) => c.startsWith("Dining and Drinking"));

const VENUE_KINDS: (SubType & { match: string })[] = [
  { id: "wedding", match: "wedding hall", label: "Wedding hall", plural: "Wedding halls", icon: PartyPopper },
  { id: "auditorium", match: "auditorium", label: "Auditorium", plural: "Auditoriums", icon: Mic },
  { id: "space", match: "event space", label: "Event space", plural: "Event spaces", icon: Building2 },
];

function venueKind(v: PlaceView): SubType {
  const l = leaves(v);
  const k = VENUE_KINDS.find((x) => l.includes(x.match));
  if (k) return k;
  return v.type.id === "banquet"
    ? { id: "banquet", label: "Banquet hall", plural: "Banquet halls", icon: PartyPopper }
    : { id: "venue", label: "Venue", plural: "Venues", icon: Building2 };
}

const hasGarden = (v: PlaceView) => leaves(v).includes("garden");

/** Count by sub-type, biggest first. */
function tally(views: PlaceView[], kind: (v: PlaceView) => SubType) {
  const m = new Map<string, { kind: SubType; count: number }>();
  for (const v of views) {
    const k = kind(v);
    const e = m.get(k.id) ?? { kind: k, count: 0 };
    e.count++;
    m.set(k.id, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

/** Areas by count (places without an area are left out). */
function areasOf(views: PlaceView[]) {
  const m = new Map<string, { slug: string; name: string; views: PlaceView[] }>();
  for (const v of views) {
    if (!v.area) continue;
    const e = m.get(v.area.slug) ?? { slug: v.area.slug, name: v.area.name, views: [] };
    e.views.push(v);
    m.set(v.area.slug, e);
  }
  return [...m.values()].sort((a, b) => b.views.length - a.views.length || a.name.localeCompare(b.name));
}

/** "3 hotels", "1 B&B" in running text. */
const kindWords = (k: SubType, n: number) => (k.id === "bnb" ? (n === 1 ? "B&B" : "B&Bs") : (n === 1 ? k.label : k.plural).toLowerCase());

/** "a, b and c". */
const listJoin = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Places someone has written up or photographed. */
const curated = (views: PlaceView[]) => views.filter((v) => v.place.media.length > 0 || !editorialIsEmpty(v.place.editorial));

// ---------------------------------------------------------------------------
// Small shared bits
// ---------------------------------------------------------------------------

function Rating({ v, className }: { v: PlaceView; className?: string }) {
  const { rating, ratingCount } = v.place;
  if (rating == null || !ratingCount) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[12px] font-semibold text-ink", className)}>
      <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
      {rating.toFixed(1)}
      <span className="font-normal text-muted">({ratingCount.toLocaleString("en-IN")})</span>
      <span className="sr-only">ratings</span>
    </span>
  );
}

/** Call / website actions, only for what the record has. Sit above the card's stretched link. */
function QuickActions({ v, compact }: { v: PlaceView; compact?: boolean }) {
  const phone = v.place.phone;
  // Compact (hotel rows): one button, call first, so the name keeps its room on a phone.
  const site = compact && phone ? null : websiteUrl(v.place.website);
  if (!phone && !site) return null;
  const base = compact
    ? "relative z-10 grid size-10 place-items-center rounded-full border border-line-strong bg-surface text-ink hover:border-ink/30"
    : "relative z-10 inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[13px] font-semibold text-ink hover:border-ink/30";
  return (
    <span className="flex shrink-0 items-center gap-2">
      {phone && (
        <a href={`tel:${phone}`} className={base} aria-label={compact ? `Call ${v.place.name}` : undefined}>
          <Phone className="size-4" aria-hidden />
          {!compact && "Call"}
        </a>
      )}
      {site && (
        <a href={site} target="_blank" rel="noopener nofollow" className={base} aria-label={compact ? `${v.place.name} website (opens in a new tab)` : undefined}>
          <Globe className="size-4" aria-hidden />
          {!compact && (
            <>
              Website <ArrowUpRight className="size-3.5 text-muted" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </>
          )}
        </a>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Hotels: a directory where the neighbourhood leads
// ---------------------------------------------------------------------------

function HotelHero({ title, city, area, filtered, all }: TypeThemeProps & { title: string }) {
  const kinds = tally(filtered, stayKind);
  const areaCount = areasOf(all).length;
  const words = kinds.map((k) => `${k.count} ${kindWords(k.kind, k.count)}`);
  return (
    <header className="flex flex-col gap-5 rounded-[28px] bg-tone-2 p-5 md:p-8">
      <div className="flex flex-col gap-2">
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-ink">
          <BedDouble className="size-4" aria-hidden /> Where to stay
        </p>
        <h1 className="font-display text-[30px] font-medium leading-[1.05] md:text-[48px]">{title}</h1>
        {filtered.length > 0 && (
          <p className="max-w-2xl text-[15px] text-ink-2 md:text-base">
            {area
              ? `${filtered.length} ${filtered.length === 1 ? "place" : "places"} to stay in ${area.name}: ${listJoin(words)}.`
              : `${filtered.length} places to stay${areaCount > 1 ? ` across ${areaCount} areas of ${city.name}. Pick a neighbourhood first, then a place.` : `: ${listJoin(words)}.`}`}
          </p>
        )}
      </div>
      {kinds.length > 1 && (
        <dl className="flex flex-wrap gap-2">
          {kinds.map(({ kind, count }) => (
            <div key={kind.id} className="inline-flex h-10 items-center gap-2 rounded-full bg-surface px-3.5 text-sm">
              <kind.icon className="size-4 text-brand" aria-hidden />
              <dt className="font-semibold">{count === 1 ? kind.label : kind.plural}</dt>
              <dd className="text-muted">{count}</dd>
            </div>
          ))}
        </dl>
      )}
    </header>
  );
}

function HotelHighlights({ city, type, all }: TypeThemeProps) {
  const areas = areasOf(all).slice(0, 6);
  const picks = curated(all).slice(0, 3);
  if (areas.length < 2 && !picks.length) return null;
  return (
    <div className="flex flex-col gap-6">
      {picks.length > 0 && (
        <section aria-labelledby="stay-picks-h" className="flex flex-col gap-3">
          <h2 id="stay-picks-h" className="font-display text-xl font-medium md:text-2xl">
            Written up by {SITE_NAME}
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {picks.map((v) => (
              <li key={v.place.id}>
                <Link href={placePath(city.slug, v.place.slug)} className="flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-surface hover:border-line-strong">
                  {v.place.media[0] && (
                    // Our own uploads at /media/<id>, sized on upload.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={placeMediaUrl(v.place.media[0])} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />
                  )}
                  <span className="flex flex-col gap-0.5 p-4">
                    <span className="text-[12px] font-semibold text-brand-ink">{[stayKind(v).label, v.area?.name].filter(Boolean).join(" · ")}</span>
                    <span className="truncate text-[16px] font-semibold">{v.place.name}</span>
                    <Rating v={v} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {areas.length >= 2 && (
        <section aria-labelledby="stay-areas-h" className="flex flex-col gap-3">
          <div>
            <h2 id="stay-areas-h" className="font-display text-xl font-medium md:text-2xl">
              Stay by neighbourhood
            </h2>
            <p className="text-sm text-muted">Where most of {city.name}&rsquo;s places to stay are</p>
          </div>
          <ul className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
            {areas.map((a) => {
              const mix = tally(a.views, stayKind).slice(0, 3);
              return (
                <li key={a.slug}>
                  <Link
                    href={`${placeTypePath(city.slug, type.id)}?area=${a.slug}`}
                    className="group flex h-full flex-col justify-between gap-3 rounded-2xl border border-line bg-surface p-3.5 hover:border-line-strong md:p-4"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-semibold">{a.name}</span>
                        <span className="block text-[13px] text-muted">{a.views.length} to stay</span>
                      </span>
                      <ArrowRight className="mt-1 size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                    <span className="line-clamp-2 text-[12px] text-ink-2">
                      {mix.map((m) => `${m.count} ${kindWords(m.kind, m.count)}`).join(" · ")}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function HotelCard({ view: v, citySlug }: { view: PlaceView; citySlug: string; index: number }) {
  const kind = stayKind(v);
  const second = [kind.label, hasDining(v) ? "also a restaurant" : null].filter(Boolean).join(", ");
  const cover = v.place.media[0];
  return (
    <li className="relative flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 transition-colors hover:border-line-strong">
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={placeMediaUrl(cover)} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl object-cover" />
      ) : (
        <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-tone-2 text-brand">
          <kind.icon className="size-5" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        {v.area && (
          <span className="flex items-center gap-1 truncate text-[12px] font-semibold text-brand-ink">
            <MapPin className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{v.area.name}</span>
          </span>
        )}
        <Link href={placePath(citySlug, v.place.slug)} className="block truncate text-[15px] font-semibold leading-snug after:absolute after:inset-0 after:rounded-2xl">
          {v.place.name}
        </Link>
        <span className="block truncate text-[13px] text-muted">{[second, v.place.address].filter(Boolean).join(" · ")}</span>
        <Rating v={v} />
      </span>
      <QuickActions v={v} compact />
    </li>
  );
}

// ---------------------------------------------------------------------------
// Banquet halls & event spaces: plan your occasion
// ---------------------------------------------------------------------------

const OCCASION_COPY: Partial<Record<PlaceType, { kicker: string; lede: (city: string) => string }>> = {
  banquet: { kicker: "Plan your occasion", lede: (c) => `Halls for weddings, receptions and family functions in ${c}.` },
  "event-space": { kicker: "Host something", lede: (c) => `Halls, auditoriums and spaces in ${c} for talks, shows, launches and get-togethers.` },
};

function HostNote({ dark }: { dark?: boolean }) {
  return (
    <Link
      href="/for-hosts"
      className={cn(
        "group flex items-center justify-between gap-3 rounded-2xl p-4 transition-colors",
        dark ? "bg-white/10 text-white hover:bg-white/15" : "border border-line bg-surface hover:border-line-strong",
      )}
    >
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold">Running an event at one of these?</span>
        <span className={cn("block text-[13px]", dark ? "text-white/70" : "text-muted")}>List it on {SITE_NAME} and sell tickets.</span>
      </span>
      <span
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-[13px] font-semibold",
          dark ? "bg-spark text-spark-ink" : "bg-ink text-surface",
        )}
      >
        List your event <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
    </Link>
  );
}

function VenueHero({ title, city, type, filtered }: TypeThemeProps & { title: string }) {
  const copy = OCCASION_COPY[type.id]!;
  const kinds = tally(filtered, venueKind);
  const areaCount = areasOf(filtered).length;
  return (
    <header className="flex flex-col gap-6 overflow-hidden rounded-[28px] bg-feature p-6 text-white md:flex-row md:items-end md:justify-between md:gap-10 md:p-10">
      <div className="flex max-w-xl flex-col gap-2">
        <p className="text-sm font-semibold text-white/70">{copy.kicker}</p>
        <h1 className="font-display text-[30px] font-medium leading-[1.05] md:text-[48px]">{title}</h1>
        <p className="text-[15px] text-white/75 md:text-base">{copy.lede(city.name)}</p>
        {filtered.length > 0 && (
          <p className="mt-2 text-[13px] text-white/60">
            {[
              ...kinds.map((k) => `${k.count} ${kindWords(k.kind, k.count)}`),
              areaCount > 1 ? `in ${areaCount} areas` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>
      <div className="md:w-[340px] md:shrink-0">
        <HostNote dark />
      </div>
    </header>
  );
}

const ASK = ["Your date, and whether it is free", "How many guests it holds", "Catering: in-house or your own", "Parking, power backup and sound limits"];

function VenueHighlights({ city, all }: TypeThemeProps) {
  const picks = curated(all).slice(0, 2);
  const phones = all.filter((v) => v.place.phone).length;
  const sites = all.filter((v) => websiteUrl(v.place.website)).length;
  const contact = [phones ? `${phones} of ${all.length} list a phone number` : null, sites ? `${sites} a website` : null].filter(Boolean).join(", ");
  return (
    <div className={cn("grid grid-cols-1 gap-3", picks.length > 0 && "md:grid-cols-[1.4fr_1fr]")}>
      <section aria-labelledby="venue-ask-h" className="rounded-3xl bg-tone-1 p-5 md:p-6">
        <h2 id="venue-ask-h" className="font-display text-xl font-medium md:text-2xl">
          Before you book, ask about
        </h2>
        <ol className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {ASK.map((q, i) => (
            <li key={q} className="flex items-start gap-2.5 text-[14px] leading-snug">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface text-[12px] font-bold text-brand">{i + 1}</span>
              <span className="pt-0.5">{q}</span>
            </li>
          ))}
        </ol>
        {contact && <p className="mt-4 text-[13px] text-ink-2">{contact}: call ahead before you visit.</p>}
      </section>

      {picks.length > 0 && (
        <section aria-labelledby="venue-picks-h" className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5 md:p-6">
          <h2 id="venue-picks-h" className="font-display text-xl font-medium md:text-2xl">
            Written up by {SITE_NAME}
          </h2>
          <ul className="flex flex-col gap-2">
            {picks.map((v) => (
              <li key={v.place.id}>
                <Link href={placePath(city.slug, v.place.slug)} className="flex items-center justify-between gap-2 text-[15px] font-semibold hover:text-brand-ink">
                  <span className="truncate">{v.place.name}</span>
                  <ArrowRight className="size-4 shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function VenueCard({ view: v, citySlug, index }: { view: PlaceView; citySlug: string; index: number }) {
  const kind = venueKind(v);
  const cover = v.place.media[0];
  const where = [v.area?.name, v.place.address].filter(Boolean).join(" · ");
  return (
    <li className="relative flex flex-col overflow-hidden rounded-3xl border border-line bg-surface transition-colors hover:border-line-strong">
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={placeMediaUrl(cover)} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
      )}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-tone-1 px-2.5 text-[12px] font-semibold text-ink">
            <kind.icon className="size-3.5 text-brand" aria-hidden />
            {kind.label}
            {hasGarden(v) && <span className="font-normal text-ink-2">· with garden</span>}
          </span>
          <span className="font-display text-lg text-muted" aria-hidden>
            {String(index + 1).padStart(2, "0")}
          </span>
        </div>
        <div className="min-w-0">
          <Link
            href={placePath(citySlug, v.place.slug)}
            className="line-clamp-2 font-display text-[22px] font-medium leading-tight after:absolute after:inset-0 after:rounded-3xl"
          >
            {v.place.name}
          </Link>
          {where && (
            <p className="mt-1 flex items-start gap-1.5 text-[13px] text-muted">
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden />
              <span className="line-clamp-2">{where}</span>
            </p>
          )}
          <Rating v={v} className="mt-1" />
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
          <QuickActions v={v} />
          {v.brand.claimed && <span className="text-[12px] font-semibold text-brand-ink">Runs its page on {SITE_NAME}</span>}
        </div>
      </div>
    </li>
  );
}

const venueTheme: PlaceTypeTheme = {
  Hero: VenueHero,
  Highlights: VenueHighlights,
  Card: VenueCard,
  listClassName: "grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4",
};

export const stayThemes: Partial<Record<PlaceType, PlaceTypeTheme>> = {
  hotel: {
    Hero: HotelHero,
    Highlights: HotelHighlights,
    Card: HotelCard,
    listClassName: "grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3",
  },
  banquet: venueTheme,
  "event-space": venueTheme,
};
