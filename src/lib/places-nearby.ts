import { distanceKm, type PlaceType } from "@/lib/places";

/**
 * Ranking for the "similar places" and "nearby" lists on a place page. Pure: callers pass the target
 * and the public candidates (already filtered to public brands, not hidden).
 */

export interface NearbyCandidate {
  id: string;
  hostId: string;
  type: PlaceType;
  areaId: string | null;
  lat: number;
  lng: number;
  cuisines: string[];
}

export interface Ranked<C> {
  item: C;
  /** Straight-line distance from the target, km. */
  km: number;
  /** Cuisines shared with the target (lower-cased). */
  shared: string[];
}

/** Similar places further than this aren't "similar nearby". */
export const SIMILAR_MAX_KM = 8;
/** "Also nearby" radius. */
export const NEARBY_MAX_KM = 3;

const lower = (xs: string[]) => new Set(xs.map((x) => x.trim().toLowerCase()).filter(Boolean));

/**
 * Same-type places, best first: each shared cuisine (up to two) counts as 1 km closer, the same area as
 * 0.5 km closer. The target, its own brand's other locations and `exclude` ids are left out.
 */
export function rankSimilar<C extends NearbyCandidate>(target: NearbyCandidate, candidates: C[], opts: { limit?: number; exclude?: Set<string>; maxKm?: number } = {}): Ranked<C>[] {
  const { limit = 6, exclude, maxKm = SIMILAR_MAX_KM } = opts;
  const mine = lower(target.cuisines);
  const out: (Ranked<C> & { score: number })[] = [];
  for (const c of candidates) {
    if (c.id === target.id || c.hostId === target.hostId || c.type !== target.type || exclude?.has(c.id)) continue;
    const km = distanceKm(target, c);
    if (km > maxKm) continue;
    const shared = [...lower(c.cuisines)].filter((x) => mine.has(x));
    const score = km - Math.min(2, shared.length) - (target.areaId && c.areaId === target.areaId ? 0.5 : 0);
    out.push({ item: c, km, shared, score });
  }
  return out
    .sort((a, b) => a.score - b.score || a.km - b.km)
    .slice(0, limit)
    .map(({ item, km, shared }) => ({ item, km, shared }));
}

/**
 * Places of other types within `maxKm`, closest first, at most `perType` of each type so the list mixes
 * cafés, bars, parks… The target's brand and `exclude` ids are left out.
 */
export function rankNearby<C extends NearbyCandidate>(target: NearbyCandidate, candidates: C[], opts: { limit?: number; perType?: number; exclude?: Set<string>; maxKm?: number } = {}): Ranked<C>[] {
  const { limit = 6, perType = 2, exclude, maxKm = NEARBY_MAX_KM } = opts;
  const all = candidates
    .filter((c) => c.id !== target.id && c.hostId !== target.hostId && c.type !== target.type && !exclude?.has(c.id))
    .map((c) => ({ item: c, km: distanceKm(target, c), shared: [] as string[] }))
    .filter((r) => r.km <= maxKm)
    .sort((a, b) => a.km - b.km);
  const per = new Map<PlaceType, number>();
  const out: Ranked<C>[] = [];
  for (const r of all) {
    const n = per.get(r.item.type) ?? 0;
    if (n >= perType) continue;
    per.set(r.item.type, n + 1);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

/** "350 m" / "1.2 km". */
export function formatKm(km: number): string {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}
