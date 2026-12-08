/**
 * Places: the fixed place-type taxonomy and the pure helpers around it (Foursquare category mapping,
 * brand-name normalisation, Indian phone numbers, place slugs, the indexability rule).
 *
 * No database or server-only imports: safe for client components, scripts and unit tests.
 */
import { hostSlugFrom, slugify } from "./slug";

// ---------------------------------------------------------------------------
// Place types
// ---------------------------------------------------------------------------

export const PLACE_TYPE_IDS = [
  "restaurant", "cafe", "bar", "pub", "brewery", "nightclub", "hotel", "banquet", "event-space", "park",
  "lake", "museum", "gallery", "theatre", "cinema", "gym", "sports", "attraction", "temple", "mall",
] as const;
export type PlaceType = (typeof PLACE_TYPE_IDS)[number];

export interface PlaceTypeInfo {
  id: PlaceType;
  label: string;
  plural: string;
  /** URL segment for the city's list page: `/<city>/places/<slug>`. Unique. */
  slug: string;
  /** schema.org type for the place's JSON-LD (see `placeSchemaType` for per-place refinement). */
  schemaType: string;
}

const t = (id: PlaceType, label: string, plural: string, slug: string, schemaType: string): PlaceTypeInfo => ({ id, label, plural, slug, schemaType });

/** Display order = the order a city's place index lists them in. */
export const PLACE_TYPES: Record<PlaceType, PlaceTypeInfo> = {
  restaurant: t("restaurant", "Restaurant", "Restaurants", "restaurants", "Restaurant"),
  cafe: t("cafe", "Cafe", "Cafes", "cafes", "CafeOrCoffeeShop"),
  bar: t("bar", "Bar", "Bars", "bars", "BarOrPub"),
  pub: t("pub", "Pub", "Pubs", "pubs", "BarOrPub"),
  brewery: t("brewery", "Brewery", "Breweries", "breweries", "Brewery"),
  nightclub: t("nightclub", "Nightclub", "Nightclubs", "nightclubs", "NightClub"),
  hotel: t("hotel", "Hotel", "Hotels", "hotels", "Hotel"),
  banquet: t("banquet", "Banquet hall", "Banquet halls", "banquet-halls", "EventVenue"),
  "event-space": t("event-space", "Event space", "Event spaces", "event-spaces", "EventVenue"),
  park: t("park", "Park", "Parks", "parks", "Park"),
  lake: t("lake", "Lake", "Lakes", "lakes", "LakeBodyOfWater"),
  museum: t("museum", "Museum", "Museums", "museums", "Museum"),
  gallery: t("gallery", "Art gallery", "Art galleries", "art-galleries", "ArtGallery"),
  theatre: t("theatre", "Theatre", "Theatres", "theatres", "PerformingArtsTheater"),
  cinema: t("cinema", "Cinema", "Cinemas", "cinemas", "MovieTheater"),
  gym: t("gym", "Gym", "Gyms", "gyms", "ExerciseGym"),
  sports: t("sports", "Sports venue", "Sports venues", "sports", "SportsActivityLocation"),
  attraction: t("attraction", "Attraction", "Attractions", "attractions", "TouristAttraction"),
  temple: t("temple", "Temple", "Temples", "temples", "PlaceOfWorship"),
  mall: t("mall", "Mall", "Malls", "malls", "ShoppingCenter"),
};

export const isPlaceType = (v: unknown): v is PlaceType => typeof v === "string" && v in PLACE_TYPES;
export const placeTypeBySlug = (slug: string): PlaceTypeInfo | null => Object.values(PLACE_TYPES).find((x) => x.slug === slug) ?? null;

/**
 * schema.org type for one place: the type's default, refined by its Foursquare categories where
 * schema.org has something more specific (a Hindu or Buddhist temple, a pub vs a bar is already split).
 */
export function placeSchemaType(type: PlaceType, categories: string[] = []): string {
  if (type === "temple") {
    if (categories.some((c) => /Hindu Temple/i.test(c))) return "HinduTemple";
    if (categories.some((c) => /Buddhist Temple/i.test(c))) return "BuddhistTemple";
  }
  return PLACE_TYPES[type].schemaType;
}

// ---------------------------------------------------------------------------
// Foursquare categories → place type
// ---------------------------------------------------------------------------

/**
 * Most specific first: the first rule whose prefix matches the label wins. Prefixes are whole
 * `A > B > C` paths, matched on segment boundaries.
 */
const FSQ_RULES: [prefix: string, type: PlaceType][] = [
  ["Dining and Drinking > Brewery", "brewery"],
  ["Dining and Drinking > Bar > Pub", "pub"],
  ["Dining and Drinking > Bar > Beer Garden", "pub"],
  ["Dining and Drinking > Bar", "bar"],
  ["Arts and Entertainment > Night Club", "nightclub"],
  ["Dining and Drinking > Cafe, Coffee, and Tea House", "cafe"],
  ["Dining and Drinking > Bakery", "cafe"],
  ["Dining and Drinking > Dessert Shop", "cafe"],
  ["Dining and Drinking > Juice Bar", "cafe"],
  ["Dining and Drinking > Bagel Shop", "cafe"],
  ["Dining and Drinking > Restaurant", "restaurant"],
  ["Dining and Drinking > Breakfast Spot", "restaurant"],
  ["Dining and Drinking > Snack Place", "restaurant"],
  ["Dining and Drinking > Food Court", "restaurant"],
  ["Dining and Drinking > Food Truck", "restaurant"],
  ["Dining and Drinking > Food Stand", "restaurant"],
  ["Travel and Transportation > Lodging > Hotel", "hotel"],
  ["Travel and Transportation > Lodging > Resort", "hotel"],
  ["Travel and Transportation > Lodging > Motel", "hotel"],
  ["Travel and Transportation > Lodging > Lodge", "hotel"],
  ["Travel and Transportation > Lodging > Bed and Breakfast", "hotel"],
  ["Travel and Transportation > Lodging > Hostel", "hotel"],
  ["Business and Professional Services > Wedding Hall", "banquet"],
  ["Business and Professional Services > Event Space", "event-space"],
  ["Business and Professional Services > Convention Center", "event-space"],
  ["Business and Professional Services > Auditorium", "event-space"],
  ["Landmarks and Outdoors > Lake", "lake"],
  ["Landmarks and Outdoors > Park", "park"],
  ["Landmarks and Outdoors > Garden", "park"],
  ["Landmarks and Outdoors > Botanical Garden", "park"],
  ["Arts and Entertainment > Museum", "museum"],
  ["Arts and Entertainment > Art Gallery", "gallery"],
  ["Arts and Entertainment > Performing Arts Venue", "theatre"],
  ["Arts and Entertainment > Comedy Club", "theatre"],
  ["Arts and Entertainment > Movie Theater", "cinema"],
  ["Sports and Recreation > Gym and Studio", "gym"],
  ["Arts and Entertainment > Stadium", "sports"],
  ["Sports and Recreation", "sports"],
  ["Arts and Entertainment > Aquarium", "attraction"],
  ["Arts and Entertainment > Zoo", "attraction"],
  ["Arts and Entertainment > Amusement Park", "attraction"],
  ["Arts and Entertainment > Water Park", "attraction"],
  ["Arts and Entertainment > Arcade", "attraction"],
  ["Arts and Entertainment > Planetarium", "attraction"],
  ["Landmarks and Outdoors > Monument", "attraction"],
  ["Landmarks and Outdoors > Historic and Protected Site", "attraction"],
  ["Landmarks and Outdoors > Scenic Lookout", "attraction"],
  ["Landmarks and Outdoors > Castle", "attraction"],
  ["Landmarks and Outdoors > Palace", "attraction"],
  ["Community and Government > Spiritual Center > Temple", "temple"],
  ["Community and Government > Spiritual Center > Hindu Temple", "temple"],
  ["Community and Government > Spiritual Center > Buddhist Temple", "temple"],
  ["Community and Government > Spiritual Center > Jain Temple", "temple"],
  ["Community and Government > Spiritual Center > Sikh Temple", "temple"],
  ["Retail > Shopping Mall", "mall"],
];

const splitFsq = (label: string) => label.split(">").map((s) => s.trim()).filter(Boolean);

/** Type for one Foursquare label ("Dining and Drinking > Restaurant > Indian Restaurant"), or null. */
export function placeTypeForFsqLabel(label: string): PlaceType | null {
  const segs = splitFsq(label);
  for (const [prefix, type] of FSQ_RULES) {
    const p = splitFsq(prefix);
    if (p.length <= segs.length && p.every((s, i) => s.toLowerCase() === segs[i].toLowerCase())) return type;
  }
  return null;
}

/** Split Foursquare's `fsq_category_labels` cell (labels joined with " ; "). */
export const splitFsqLabels = (cell: string | null | undefined) => (cell ?? "").split(";").map((s) => s.trim()).filter(Boolean);

/** A place's type from all its Foursquare labels: the first (primary) label that maps wins. */
export function placeTypeForFsq(labels: string[] | string): PlaceType | null {
  for (const l of typeof labels === "string" ? splitFsqLabels(labels) : labels) {
    const type = placeTypeForFsqLabel(l);
    if (type) return type;
  }
  return null;
}

/**
 * Cuisines and descriptive tags from Foursquare labels: the leaf of each label, when it's more
 * specific than the type itself. "Indian Restaurant" → cuisine "Indian"; "Lounge" → tag "Lounge".
 */
export function fsqTags(labels: string[]): { cuisines: string[]; tags: string[] } {
  const cuisines = new Set<string>();
  const tags = new Set<string>();
  for (const l of labels) {
    const segs = splitFsq(l);
    if (segs.length < 2) continue;
    const leaf = segs[segs.length - 1];
    if (segs[0] === "Dining and Drinking" && segs[1] === "Restaurant" && segs.length > 2) {
      const c = leaf.replace(/\s+(Restaurant|Joint|Place|Shop|Spot)$/i, "").trim();
      if (c && !/^(Fast Food|Comfort Food|Theme|Multicuisine Indian)$/i.test(c)) cuisines.add(c);
      else tags.add(leaf);
    } else if (segs.length > 2 || segs[0] === "Dining and Drinking") tags.add(leaf);
  }
  return { cuisines: [...cuisines], tags: [...tags].filter((x) => !cuisines.has(x)) };
}

// ---------------------------------------------------------------------------
// Brand names
// ---------------------------------------------------------------------------

/** Company-form suffixes dropped when comparing names. */
const COMPANY_RE = /\b(private limited|pvt\.? ?ltd\.?|pvt|ltd\.?|limited|llp|inc\.?|co\.)\s*$/i;

/**
 * Names that are just a category word ("Cafe", "Hanuman Mandir", "Gym"). Places with these names are
 * never grouped into one brand, and never matched to an existing host by name.
 */
const GENERIC_WORDS = new Set([
  "the", "a", "and", "of", "new", "shri", "shree", "sri", "jai", "om", "hotel", "restaurant", "restro", "cafe", "café", "coffee", "tea", "bar", "pub", "lounge",
  "dhaba", "bakery", "bakers", "sweets", "family", "pure", "veg", "garden", "park", "lake", "talao", "talav", "mandir", "temple", "gurudwara", "masjid", "gym",
  "fitness", "club", "hall", "lawn", "lawns", "banquet", "mall", "cinema", "theatre", "museum", "ground", "stadium", "pool", "swimming", "sports", "nagpur",
  "hanuman", "ganesh", "ganpati", "shiv", "shiva", "sai", "durga", "ram", "krishna", "balaji", "datta", "mahadev", "devi", "mata", "lodge", "inn", "residency",
  "resort", "court", "center", "centre", "food", "point", "corner", "joint", "kitchen", "chinese", "indian", "fast",
]);

/**
 * Comparable form of a brand/place name: lower-case ASCII, punctuation and company suffixes
 * ("Pvt Ltd") gone, branch suffixes ("- Dharampeth", "(Sadar)", ", Civil Lines", "Nagpur") cut.
 * `localities` (area and city names) are also stripped from the end.
 */
export function normaliseBrandName(name: string, localities: string[] = []): string {
  let s = name.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  // Branch suffix after a separator, or in brackets.
  s = s.replace(/\s*\(.*$/, "").replace(/\s+[-–—|@:]\s+.*$/, "").replace(/\s*,.*$/, "");
  s = s.toLowerCase().replace(/&/g, " and ").replace(/['’`]/g, "");
  for (let i = 0; i < 3; i++) s = s.replace(COMPANY_RE, "").trim();
  s = s.replace(/[^a-z0-9]+/g, " ").trim();
  s = s.replace(/^the\s+/, "");
  const locs = [...localities, "nagpur"].map((l) => l.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  let changed = true;
  while (changed) {
    changed = false;
    s = s.replace(/\s+(branch|outlet|road)$/, () => ((changed = true), ""));
    for (const l of locs) {
      if (s.length > l.length && s.endsWith(" " + l)) {
        s = s.slice(0, -l.length - 1).trim();
        changed = true;
      }
    }
  }
  return s.replace(/\s+/g, " ").trim();
}

/** True when a normalised name is too generic to identify a brand (all category/stop words, or very short). */
export function isGenericName(normalised: string): boolean {
  const words = normalised.split(" ").filter(Boolean);
  if (normalised.replace(/ /g, "").length < 4) return true;
  return words.every((w) => GENERIC_WORDS.has(w) || /^\d+$/.test(w));
}

/** Types whose same-named places are plausibly one business (a chain). Temples, parks etc. never group. */
export const GROUPABLE_TYPES: ReadonlySet<PlaceType> = new Set<PlaceType>(["restaurant", "cafe", "bar", "pub", "brewery", "nightclub", "hotel", "banquet", "cinema", "gym", "mall"]);

/** Display name for a brand from one of its places' names: the branch suffix and company form removed. */
export function brandDisplayName(placeName: string): string {
  let s = placeName.replace(/\s*\(.*$/, "").replace(/\s+[-–—|@:]\s+.*$/, "").trim();
  for (let i = 0; i < 3; i++) s = s.replace(COMPANY_RE, "").replace(/[\s,.-]+$/, "").trim();
  return s || placeName.trim();
}

// ---------------------------------------------------------------------------
// Phones
// ---------------------------------------------------------------------------

/**
 * An Indian phone number as E.164 (`+91` + 10 digits), or null. Takes the first usable number when
 * the field holds several ("0712 2345678 / 98230 12345"). Handles +91 / 91 / 0091 / leading 0.
 * Mobiles start 6–9; landlines are STD code + number (Nagpur 712…), so any 10 digits not starting 0/1.
 */
export function normaliseIndianPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  for (const part of raw.split(/[,/;|]|\bor\b/i)) {
    let d = part.replace(/\D/g, "");
    if (d.startsWith("0091")) d = d.slice(4);
    else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
    else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    if (/^[2-9]\d{9}$/.test(d)) return `+91${d}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Slugs
// ---------------------------------------------------------------------------

export const PLACE_SLUG_MAX = 80;
const PLACE_SLUG_NAME_MAX = 50;

/** "Café Domino's" → "Cafe Dominos": accents folded, apostrophes dropped, ready for `slugify`. */
export const slugText = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’`]/g, "");

/** Default brand (host) handle for a name, via `hostSlugFrom` but with accents and apostrophes handled. */
export const brandSlugFrom = (name: string) => hostSlugFrom(slugText(name));

/**
 * Base slug for a place: its name plus its area, so branches read apart ("cafe-coffee-day-dharampeth").
 * The area isn't repeated when the name already ends in it; branch and keyword suffixes are dropped.
 * Unique-per-city is `uniquePlaceSlug`'s job.
 */
export function placeSlugBase(name: string, areaName?: string | null, cityName?: string | null): string {
  // Keep the business name, not the listing's keyword stuffing: drop "- Best cakes in Nagpur", "(…)",
  // and anything from the city's name on ("Wakeupum Cafe Nagpur Best South Indian…").
  let clean = brandDisplayName(name);
  if (cityName) {
    const cut = clean.replace(new RegExp(`\\s+(in\\s+)?${cityName.replace(/[^A-Za-z ]/g, "")}\\b.*$`, "i"), "").trim();
    if (cut.length >= 3) clean = cut;
  }
  let n = slugify(slugText(clean)) || "place";
  // Cap the name part at a word boundary so the area still fits.
  if (n.length > PLACE_SLUG_NAME_MAX) n = n.slice(0, PLACE_SLUG_NAME_MAX).replace(/-[^-]*$/, "") || n.slice(0, PLACE_SLUG_NAME_MAX);
  const a = areaName ? slugify(slugText(areaName)) : "";
  const s = a && !n.endsWith(a) && !n.includes(`-${a}-`) ? `${n}-${a}` : n;
  return s.slice(0, PLACE_SLUG_MAX).replace(/-+$/, "");
}

/** `base`, or `base-2`, `base-3`… — the first one `taken` says is free. */
export async function uniquePlaceSlug(base: string, taken: (slug: string) => boolean | Promise<boolean>): Promise<string> {
  let s = base;
  for (let i = 2; await taken(s); i++) s = `${base.slice(0, PLACE_SLUG_MAX - String(i).length - 1).replace(/-+$/, "")}-${i}`;
  return s;
}

// ---------------------------------------------------------------------------
// Geography
// ---------------------------------------------------------------------------

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** How close a place must be to an area's centre to be put in it when the address doesn't name one. */
export const AREA_RADIUS_KM = 2.5;

/**
 * The area a place is in: one whose name appears in the address/locality (longest name wins), else
 * the nearest area centre within AREA_RADIUS_KM, else null.
 */
export function matchArea<A extends { id: string; name: string; lat: number; lng: number }>(areas: A[], p: { text?: string | null; lat: number; lng: number }): A | null {
  const text = ` ${(p.text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const named = areas
    .filter((a) => text.includes(` ${a.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `))
    .sort((x, y) => y.name.length - x.name.length)[0];
  if (named) return named;
  let best: A | null = null;
  let bestKm = AREA_RADIUS_KM;
  for (const a of areas) {
    const km = distanceKm(a, p);
    if (km <= bestKm) [best, bestKm] = [a, km];
  }
  return best;
}

// ---------------------------------------------------------------------------
// Indexability
// ---------------------------------------------------------------------------

export const PLACE_STATUSES = ["unverified", "verified", "hidden"] as const;
export type PlaceStatus = (typeof PLACE_STATUSES)[number];

/** A Google check older than this no longer counts towards indexing. */
// Google allows caching non-ID content (incl. businessStatus) for at most 30 days, so the check that
// makes an unclaimed place indexable expires after 30 days and the matcher rechecks monthly.
export const GOOGLE_CHECK_MAX_AGE_DAYS = 30;

/**
 * Whether a place page may be indexed (otherwise it renders with `noindex` and stays out of the sitemap):
 *   - never when the place is `hidden` (it shouldn't render at all);
 *   - always when its brand is claimed (a real host answers for it);
 *   - else only when we verified it (`verified`) AND Google says it's OPERATIONAL AND that check is
 *     at most GOOGLE_CHECK_MAX_AGE_DAYS old.
 */
export function placeIndexable(
  p: { status: PlaceStatus | string; googleBusinessStatus: string | null; googleCheckedAt: string | null },
  brand: { claimed: boolean },
  now = new Date(),
): boolean {
  if (p.status === "hidden") return false;
  if (brand.claimed) return true;
  if (p.status !== "verified" || p.googleBusinessStatus !== "OPERATIONAL" || !p.googleCheckedAt) return false;
  const checked = Date.parse(p.googleCheckedAt);
  if (Number.isNaN(checked)) return false;
  return now.getTime() - checked <= GOOGLE_CHECK_MAX_AGE_DAYS * 86_400_000;
}

/** Public path of a city's list of one place type. */
export const placeTypePath = (citySlug: string, type: PlaceType) => `/${citySlug}/places/${PLACE_TYPES[type].slug}`;
