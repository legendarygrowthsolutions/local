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

// ---------- same event under two unrelated titles ----------

/** What else we know about a copy, for `likelySame`. */
export interface PartyCand extends MatchCand {
  address: string;
  /** Organiser as published. Platforms without one repeat the venue here. */
  host: string;
  /** Lowest paid price in rupees; null when free or unknown. */
  price: number | null;
  /** Sync category ("music", "screenings", …); null when it couldn't tell. */
  kind: string | null;
}

/** Words that don't tell one venue (or company) from another. */
const GENERIC = new Set(["the", "and", "nagpur", "bar", "grill", "cafe", "lounge", "club", "kitchen", "restaurant", "hotel", "resort", "resorts", "hall", "venue", "private", "limited", "pvt", "ltd", "llp", "events", "entertainment"]);
const words = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f'’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
/** "Skylite Lounge" and "SKY LITE" → "skylite". */
const core = (s: string) => words(s).filter((w) => !GENERIC.has(w)).join("");
const sameName = (a: string, b: string) => {
  const [x, y] = [core(a), core(b)].sort((p, q) => p.length - q.length);
  return x.length >= 4 && (x === y || (x.length >= 5 && y.startsWith(x)));
};
/** A street or locality isn't a building: "Mount Road" in an address proves nothing. */
const STREET = /\b(road|rd|street|nagar|chowk|square|marg|layout|lines|colony)\b/i;
const inAddress = (venue: string, address: string) => core(venue).length >= 5 && !STREET.test(venue) && ` ${words(address).join(" ")} `.includes(` ${words(venue).join(" ")} `);

const OCCASIONS: [string, RegExp][] = [
  ["new year", /\bnye|new year|\b31st\b|countdown|ball drop/i],
  ["christmas", /christmas|\bx-?\s?mas\b|santa/i],
  ["holi", /\bholi\b|rang ?panchami/i],
  ["halloween", /halloween/i],
  ["valentine", /valentine/i],
  ["navratri", /navratri|garba|dandiya/i],
  ["diwali", /diwali|deepavali/i],
];
const occasion = (t: string) => OCCASIONS.find(([, re]) => re.test(t))?.[0] ?? null;
/** Nights a venue sells under whatever name the platform likes. Plays, comedy and talks are known by their title. */
const PARTY = new Set(["music", "festivals"]);

/**
 * The same event sold under unrelated titles on two platforms ("The Grand DJ Night | Skylite Lounge" and "31st Blast
 * Under the Sky", both on the Fortune Mall rooftop). Titles can't decide, so everything else has to agree: start, spot,
 * venue name (or one venue named in the other's address), kind of event, and then the occasion, price or organiser.
 * Only for the event sync; the caller must also check the match is one to one. Returns the reasons, or null.
 */
export function likelySame(a: PartyCand, b: PartyCand): string[] | null {
  if (a.src === b.src || !a.geo || !b.geo || km(a, b) > SAME_PLACE_KM) return null;
  const apart = Math.abs(new Date(a.start).getTime() - new Date(b.start).getTime());
  if (apart > START_TOLERANCE_MS) return null;

  const sameVenue = sameName(a.venue, b.venue) || sameName(a.host, b.venue) || sameName(a.venue, b.host);
  // One building, but maybe two businesses in it: ask for the exact start and more agreement below.
  const sameBuilding = !sameVenue && apart <= 5 * 60000 && (inAddress(a.venue, b.address) || inAddress(b.venue, a.address));
  if (!sameVenue && !sameBuilding) return null;

  const [oa, ob] = [occasion(a.title), occasion(b.title)];
  if (oa && ob && oa !== ob) return null;
  const why: string[] = [];
  if (oa && oa === ob) why.push(`both ${oa} events`);
  if (a.price && a.price === b.price) why.push(`same price ₹${a.price}`);
  if (sameName(a.host, b.host) && !sameName(a.host, a.venue) && !sameName(b.host, b.venue)) why.push("same organiser");

  const party = PARTY.has(a.kind ?? "") && PARTY.has(b.kind ?? "");
  if (!party) {
    // Two screenings at one bar differ only in the match being shown, so their titles must decide.
    if (!a.kind || a.kind !== b.kind || a.kind === "screenings") return null;
    if (titleSim(a.title, b.title, [a.venue, b.venue]) === 0) return null;
  }
  if (why.length < (party && sameVenue ? 1 : 2)) return null;
  return [sameVenue ? "same venue" : "same building", ...why];
}

/** One event's address on a platform, however it was written: TicketWings pages are found by number, whatever follows it. */
const linkKey = (url: string) => {
  const tw = url.match(/ticketwings\.in\/event\/(\d+)/);
  return tw ? `tw:${tw[1]}` : url.replace(/^https?:\/\/(www\.|in\.)?/, "").replace(/[?#].*$/, "").toLowerCase();
};
/** On 31 December every party is a New Year party, whether or not its title says so. */
const occasionOn = (c: MatchCand) => (c.start.slice(5, 10) === "12-31" ? "new year" : occasion(c.title));

/**
 * Do we already have an event that a listings site (nagpurevents.in) mentions? Such a site only fills gaps, so a wrong yes
 * costs little (its copy is folded away), while a wrong no shows one event twice. Its times are often off by hours, so the
 * day has to match, not the hour. `start` is IST.
 */
export function alreadyListed(mention: PartyCand & { url: string }, known: PartyCand & { url: string }): boolean {
  if (linkKey(mention.url) === linkKey(known.url)) return true;
  if (mention.start.slice(0, 10) !== known.start.slice(0, 10)) return false;
  const placed = mention.geo && known.geo;
  if (placed && km(mention, known) > NEAR_KM) return false;
  const sim = titleSim(mention.title, known.title, [mention.venue, known.venue]);
  if (sim >= TITLE_STRONG) return true;
  if (!sameName(mention.venue, known.venue) && !sameName(mention.host, known.venue)) return false;
  const o = occasionOn(mention);
  return sim >= TITLE_FLOOR || (o !== null && o === occasionOn(known) && known.kind !== "screenings");
}
