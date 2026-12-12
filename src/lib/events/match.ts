/**
 * Is this the same event listed on two platforms? Used by the event sync to merge copies into one
 * listing that links to every platform. A wrong merge sends a buyer to the wrong event's ticket
 * page, so the title always has to agree: place and time alone are not enough (one venue runs a
 * screening and a gig on the same evening).
 */
export interface MatchCand {
  /** Platform key, e.g. "district". */
  src: string;
  title: string;
  venue: string;
  /** First upcoming session, ISO. Only this one is compared. */
  start: string;
  lat: number;
  lng: number;
  /** False when the venue isn't known (the point is just the city centre), so distance says nothing. */
  geo: boolean;
}

export const START_TOLERANCE_MS = 30 * 60000;
/** Same building. */
export const SAME_PLACE_KM = 0.2;
/** Same neighbourhood: platforms pin one venue a few streets apart. */
export const NEAR_KM = 2;
/** Two platforms, same place and time: at least this much of the shorter title must match. */
export const TITLE_FLOOR = 0.4;
/** Without a matching place, or only nearby: the titles have to carry it. */
export const TITLE_STRONG = 0.6;
/** One platform listing an event twice is rare; two different events at one venue is common. */
export const TITLE_SAME_SOURCE = 0.8;

const STOP = new Set(["the", "and", "live", "nagpur", "with", "show", "tour", "india", "concert", "event", "events", "presents", "feat", "featuring", "tickets", "edition", "for", "from"]);
const split = (s: string) => s.toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));

export const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot((a.lat - b.lat) * 111.2, (a.lng - b.lng) * 111.2 * Math.cos((a.lat * Math.PI) / 180));

/**
 * Share of the shorter title's words found in the other (0 to 1). Words of the venue's name are left
 * out first ("… at The Studs" says where, not what), unless a title is nothing but the venue's name.
 */
export function titleSim(a: string, b: string, venues: string[] = []) {
  const place = new Set(venues.flatMap(split));
  const wa = split(a);
  const wb = split(b);
  const ka = wa.filter((w) => !place.has(w));
  const kb = wb.filter((w) => !place.has(w));
  // An event named after its venue ("Winter Yard"): the venue's words are the title, so keep them on both sides.
  const strip = ka.length > 0 && kb.length > 0;
  const A = new Set(strip ? ka : wa);
  const B = new Set(strip ? kb : wb);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

export interface MatchResult {
  same: boolean;
  /** Same place and time but the titles don't agree: kept apart, worth a human look. */
  possible: boolean;
  km: number;
  sim: number;
}

export function sameEvent(a: MatchCand, b: MatchCand): MatchResult {
  const d = km(a, b);
  const sim = titleSim(a.title, b.title, [a.venue, b.venue]);
  const no = { same: false, possible: false, km: d, sim };
  if (Math.abs(new Date(a.start).getTime() - new Date(b.start).getTime()) > START_TOLERANCE_MS) return no;
  const placed = a.geo && b.geo;
  if (placed && d > NEAR_KM) return no;
  let same: boolean;
  if (a.src === b.src) same = sim >= TITLE_SAME_SOURCE;
  else if (placed && d <= SAME_PLACE_KM) same = sim >= TITLE_FLOOR;
  else same = sim >= TITLE_STRONG;
  return { same, possible: !same && placed && d <= SAME_PLACE_KM && a.src !== b.src, km: d, sim };
}
