import { externalBooking } from "@/lib/external-booking";

/**
 * An imported event can be on sale on several ticketing platforms at once. Each copy the sync finds
 * becomes an "offer": where to book and the lowest price still on sale there.
 */
export const PLATFORM_NAMES = { bookmyshow: "BookMyShow", district: "District", ticketwings: "TicketWings", sortmyscene: "SortMyScene", nagpurevents: "NagpurEvents" } as const;
export type OfferSource = keyof typeof PLATFORM_NAMES;
const ORDER = Object.keys(PLATFORM_NAMES);

export interface PlatformOffer {
  source: string;
  /** "BookMyShow"; the bare host name for a platform we don't know. */
  platform: string;
  url: string;
  /** Lowest listed ticket price in rupees, before the platform's own fees. Null = free entry. */
  priceFrom: number | null;
  soldOut: boolean;
  /** When the sync last saw it there (ISO), if known. */
  checkedAt: string | null;
}

/** The same "from" price rule the listing cards use: cheapest tier still on sale; free only when every tier is. */
export function offerFromTiers(tiers: { price: number; soldOut: boolean }[]): { priceFrom: number | null; soldOut: boolean } {
  const sellable = tiers.filter((t) => !t.soldOut);
  const pool = (sellable.length ? sellable : tiers).map((t) => t.price);
  if (!pool.length || Math.max(...pool) === 0) return { priceFrom: null, soldOut: tiers.length > 0 && !sellable.length };
  return { priceFrom: Math.min(...pool), soldOut: !sellable.length };
}

/** Cheapest first; platforms that are sold out go last. Ties keep a fixed platform order so the page doesn't shuffle. */
export function sortOffers<T extends Pick<PlatformOffer, "source" | "priceFrom" | "soldOut">>(offers: T[]): T[] {
  const pos = (s: string) => (ORDER.indexOf(s) + 1 || ORDER.length + 1);
  return [...offers].sort((a, b) => Number(a.soldOut) - Number(b.soldOut) || (a.priceFrom ?? 0) - (b.priceFrom ?? 0) || pos(a.source) - pos(b.source) || a.source.localeCompare(b.source));
}

type OfferRow = Pick<PlatformOffer, "source" | "url" | "priceFrom" | "soldOut"> & { checkedAt: string | null };

/**
 * What the event page shows: the stored offers plus the listing's own link when the sync hasn't recorded
 * it as an offer yet (listings imported before offers existed, or added by hand), sorted for display.
 * Links that aren't plain web addresses are dropped.
 */
export function platformOffers(rows: OfferRow[], primary: { url: string | null; priceFrom: number | null; soldOut: boolean }): PlatformOffer[] {
  const out: PlatformOffer[] = [];
  const add = (r: OfferRow) => {
    const link = externalBooking(r.url, r.priceFrom === null);
    if (!link) return;
    const platform = link.platform ?? new URL(r.url).hostname.replace(/^www\./, "");
    if (out.some((o) => o.platform === platform)) return;
    out.push({ source: r.source, platform, url: r.url, priceFrom: r.priceFrom, soldOut: r.soldOut, checkedAt: r.checkedAt });
  };
  for (const r of rows) add(r);
  if (primary.url) {
    const name = externalBooking(primary.url, false)?.platform;
    const source = (Object.keys(PLATFORM_NAMES) as OfferSource[]).find((k) => PLATFORM_NAMES[k] === name) ?? "other";
    add({ source, url: primary.url, priceFrom: primary.priceFrom, soldOut: primary.soldOut, checkedAt: null });
  }
  return sortOffers(out);
}
