/**
 * KheloMore raw data → our Host / Venue / Resource / SlotRule (and tournament Listing) shapes.
 *
 * A port of the KheloMore sections of `scripts/crawl/build.mjs` (venues → venues, courts, slot rules;
 * tournaments → listings), made city-generic: the city's name, centre and areas come from the
 * database instead of the hard-coded Nagpur list. The rules are the same:
 *   - a court's weekday + weekend slot grid gives its opening hours, base hourly price (cheapest weekday
 *     hour), peak price (dearest hour) and peak windows; 30-minute slot prices are doubled to hourly;
 *   - slots before 05:00 and ones straddling midnight are ignored (one window per day);
 *   - no slot grid → a grid from the venue's listed hours and min/max price (higher price from 17:00
 *     on weekdays, all day at weekends when the prices differ);
 *   - a court whose sport we don't list, or with neither slots nor a listed price, is dropped, and a
 *     venue left with no courts is dropped ("no bookable courts").
 *
 * Pure: no database or server-only imports, so the CLI, the admin import and unit tests share it.
 */
import { createHash } from "node:crypto";
import { STANDARD_TICKET, type Area, type Host, type Listing, type Resource, type Session, type SlotRule, type TicketType, type Venue } from "@/contracts";
import { slugify } from "@/lib/slug";

// ---------------------------------------------------------------------------
// Raw shapes (what the GraphQL API returns; see client.ts)
// ---------------------------------------------------------------------------

export interface KmSlot {
  startTime: string;
  endTime: string;
  price: number | string | null;
  discountedPrice?: number | string | null;
  specialPrice?: number | string | null;
  status?: string | null;
  isPopulerSlot?: boolean | null;
}
export interface KmProperty {
  id: number;
  name: string;
  capacity?: number | null;
  minCapacity?: number | null;
  dimension?: string | null;
  minDurationPolicy?: number | null;
  advancedBookingDays?: number | null;
  sports?: { name: string }[] | null;
}
export interface KmVenue {
  id: number;
  name: string;
  aboutDetail?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  locality?: string | null;
  subLocality?: string | null;
  cityName?: string | null;
  pinCode?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  maxPrice?: number | string | null;
  minPrice?: number | string | null;
  phone?: string | null;
  tandc?: string | null;
  thingstoremember?: string | null;
  active?: boolean | null;
  status?: string | null;
  bookingCount?: number | null;
  location?: { lat: number | string; lon: number | string } | null;
  imageURLs?: string[] | null;
  mainImageURL?: string | null;
  amenities?: { name: string }[] | null;
  properties?: KmProperty[] | null;
  cancellationPolicy?: { policyName?: string; description?: string | null }[] | null;
  /** `${propertyId}:weekday` / `${propertyId}:weekend` → that day's slots. */
  slots: Record<string, KmSlot[]>;
}
export interface KmTicket {
  id: number;
  name: string;
  description?: string | null;
  price: number;
  disPrice?: number | null;
  isFree?: boolean | null;
  availableTicketCount?: number | null;
  isActive?: boolean | null;
}
export interface KmEvent {
  id: number;
  name: string;
  description?: string | null;
  sportName?: string | null;
  venueName?: string | null;
  hostName?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  /** Often null on leagues (only a start date). */
  startTime?: string | null;
  endTime?: string | null;
  registrationEndDate?: string | null;
  minAge?: number | null;
  address?: string | null;
  area?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  termsAndCondition?: string | null;
  cancellationPolicy?: string | null;
  coverImageUrls?: string[] | null;
  tickets?: KmTicket[];
}
/** One fetch. Same shape as `src/db/seed/real/raw/khelomore.json` (plus `failures`). */
export interface KmSnapshot {
  source: "khelomore.com";
  crawledAt: string;
  sampleDates: { weekday: string; weekend: string };
  venues: KmVenue[];
  events: KmEvent[];
  /** Requests that failed after retries (a venue's details or one court's slots). Absent in CLI files. */
  failures?: KmFailure[];
}
export interface KmFailure {
  venueId: number | null;
  step: "venue" | "slots" | "events";
  error: string;
}

/** What the transform needs to know about the city. */
export interface CityContext {
  id: string;
  slug: string;
  name: string;
  lat: number;
  lng: number;
  /** The city's areas from the database. */
  areas: Area[];
}

// ---------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------

/**
 * Id prefix per city. Nagpur keeps `ngp` so imports match the rows the CLI seeded (h_ngp_*, v_ngp_km*,
 * r_ngp_km*, sr_r_ngp_km*, l_ngp_*); other cities use their slug.
 */
export const cityPrefix = (city: { slug: string }) => (city.slug === "nagpur" ? "ngp" : slugify(city.slug).replace(/-/g, "").slice(0, 12));

export const kmIds = (city: { slug: string }) => {
  const p = cityPrefix(city);
  return {
    host: (name: string) => `h_${p}_${slugify(clean(name)).slice(0, 40)}`,
    venue: (kmId: number | string) => `v_${p}_km${kmId}`,
    resource: (propertyId: number | string) => `r_${p}_km${propertyId}`,
    rule: (resourceId: string) => `sr_${resourceId}`,
    listing: (key: string) => `l_${p}_${hash(key)}`,
    venuePrefix: `v_${p}_km`,
    resourcePrefix: `r_${p}_km`,
    /** KheloMore venue id from one of our venue ids, or null when it isn't one. */
    sourceIdOf: (venueId: string) => (venueId.startsWith(`v_${p}_km`) ? Number(venueId.slice(`v_${p}_km`.length)) || null : null),
  };
};

// ---------------------------------------------------------------------------
// Helpers (as in build.mjs)
// ---------------------------------------------------------------------------

export const hash = (s: string, n = 8) => createHash("sha1").update(s).digest("hex").slice(0, n);
export const clean = (s: string | null | undefined) => (s ?? "").replace(/ /g, " ").replace(/[ \t]+/g, " ").trim();
const pad = (n: number) => String(n).padStart(2, "0");
const istAt = (ymd: string, hhmm: string) => `${ymd}T${hhmm.length === 5 ? hhmm + ":00" : hhmm}+05:30`;
const minsOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const ist = (iso: string) => `${new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 19)}+05:30`;

/** "SHARON VERMA LIVE IN NAGPUR" → "Sharon Verma Live in Nagpur"; mixed-case titles are left alone. */
export function titleCase(s: string) {
  s = clean(s);
  if (/[a-z]/.test(s)) return s;
  const small = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "the", "to", "with", "x"]);
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && small.has(w) ? w : w.replace(/^[a-z]/, (c) => c.toUpperCase())))
    .join(" ");
}

/** Joined sentences and single newlines become paragraphs. */
function paragraphs(text: string) {
  let t = clean(String(text ?? "").replace(/\r/g, ""));
  if (!t.includes("\n")) t = t.replace(/\)(?=[A-Z])/g, ")\n").replace(/([a-z])(?=[A-Z][a-z&]{2,}[\s A-Z])/g, "$1\n");
  return t
    .replace(/\s*•\s*/g, "\n• ")
    .replace(/([.!?])(?=[A-Z][a-z])/g, "$1\n")
    .split(/\n+/)
    .map((p) => clean(p))
    .filter(Boolean)
    .join("\n\n");
}
function summaryOf(text: string, max = 150) {
  const paras = text.split("\n\n");
  const first = paras.find((p) => p.length > 60 && /[.!?]/.test(p)) ?? [...paras].sort((a, b) => b.length - a.length)[0];
  const sentence = first.match(/^.{20,}?[.!?](?=\s|$)/)?.[0] ?? first;
  return sentence.length <= max ? sentence : sentence.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
}
export const htmlText = (html: string | null | undefined) =>
  clean(
    String(html ?? "")
      .replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&nbsp;/g, " "),
  )
    .split("\n")
    .map((l) => clean(l).replace(/^[-•\d.)\s]+(?=\S)/, ""))
    .filter(Boolean);

// ---------------------------------------------------------------------------
// Areas (city-generic version of build.mjs's areaFor)
// ---------------------------------------------------------------------------

const km2 = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

/** Neighbourhoods named in addresses that aren't areas themselves → the area slug they belong to (per city). */
const AREA_ALIASES: Record<string, Record<string, string>> = {
  nagpur: {
    untkhana: "medical-square", "medical chowk": "medical-square", dighori: "wathoda", pardi: "wathoda", drugdhamna: "wadi", somalwada: "manish-nagar",
    "gandhi bagh": "ramdaspeth", dhantoli: "ramdaspeth", "temple road": "civil-lines", "abhyankar nagar": "dharampeth", "shivaji nagar": "dharampeth",
    "katol road": "outskirts", mansar: "outskirts",
  },
};
/** Further than this from the city centre → the city's "outskirts" area, when it has one. */
const OUTSKIRTS_KM = 18;

/**
 * The area for an address: an area named in it (longest name first), else a per-city alias, else the
 * "outskirts" area beyond 18 km, else the nearest area. No coordinates → the area nearest the centre.
 */
export function areaFor(city: CityContext, lat: number, lng: number, address = ""): Area | null {
  const areas = city.areas.filter((a) => a.slug !== "outskirts");
  const outskirts = city.areas.find((a) => a.slug === "outskirts") ?? null;
  const text = address.toLowerCase();
  const named = [...areas].sort((a, b) => b.name.length - a.name.length).find((a) => text.includes(a.name.toLowerCase()));
  if (named) return named;
  const alias = Object.entries(AREA_ALIASES[city.slug] ?? {}).find(([k]) => text.includes(k));
  const aliased = alias && city.areas.find((a) => a.slug === alias[1]);
  if (aliased) return aliased;
  const centre = { lat: city.lat, lng: city.lng };
  const nearest = (p: { lat: number; lng: number }) => [...areas].sort((a, b) => km2(p, a) - km2(p, b))[0] ?? outskirts;
  if (!lat || !lng) return nearest(centre);
  const p = { lat, lng };
  if (outskirts && km2(p, centre) > OUTSKIRTS_KM) return outskirts;
  return nearest(p);
}

// ---------------------------------------------------------------------------
// Venues → venues, courts, slot rules
// ---------------------------------------------------------------------------

const SPORT: Record<string, string> = {
  pickleball: "pickleball", badminton: "badminton", "box cricket": "box-cricket", cricket: "box-cricket", football: "football", "table tennis": "table-tennis",
  snooker: "snooker-pool", pool: "snooker-pool", esports: "gaming", foosball: "gaming", "go carting": "go-karting", "go karting": "go-karting",
  paintball: "paintball",
};
const INDOOR = new Set(["badminton", "table-tennis", "snooker-pool", "gaming"]);
const SPORT_NAME: Record<string, string> = {
  pickleball: "pickleball", badminton: "badminton", "box-cricket": "box cricket", football: "football", "table-tennis": "table tennis",
  "snooker-pool": "snooker & pool", gaming: "gaming", "go-karting": "go-karting", paintball: "paintball",
};
const fmtHour = (hhmm: string) => {
  let m = minsOf(hhmm);
  if (m >= 1439) m = 1440;
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? ":" + pad(mm) : ""} ${h < 12 ? "AM" : "PM"}`;
};

interface Grid {
  from: number;
  to: number;
  price: number;
}

/** A venue as we'd store it. Host slug is picked at apply time (it must be unique across the table). */
export interface KmVenueOut {
  sourceId: number;
  host: Omit<Host, "slug">;
  venue: Venue;
  resources: Resource[];
  rules: SlotRule[];
  /** The listed number (raw), for the linked place. */
  phone: string | null;
  bookingCount: number;
  /** Per-court notes ("no slots on KheloMore, hours/prices from listing", "dropped court: …"). */
  notes: string[];
  /** Raw open/close ("06:00"/"23:00") for the place's opening hours. */
  hours: { open: string | null; close: string | null };
}
export interface KmDropped {
  sourceId: number;
  name: string;
  reasons: string[];
}

export function hostFor(city: CityContext, name: string, type: Host["type"], website: string | null, now: Date): Omit<Host, "slug"> {
  const brandName = clean(name);
  return {
    id: kmIds(city).host(brandName),
    userId: null,
    type,
    brandName,
    cityId: city.id,
    bio: type === "venue" ? `${brandName}, ${city.name}.` : `${brandName} organises events in ${city.name}.`,
    instagram: null,
    kycStatus: "none",
    status: "approved",
    since: now.toISOString().slice(0, 10),
    contactName: brandName,
    contactPhone: "",
    email: null,
    website,
    gstin: null,
    expectedPerMonth: "1–2",
    wantsPaid: true,
    documents: [],
    reviewNote: null,
    submittedAt: ist(now.toISOString()),
    settings: null,
    mode: "marketplace",
    // Claimed in the flag sense (so discovery lists its venues) but with no members; see claims.ts.
    claimed: true,
  };
}

/** One raw venue → our shapes, or the reasons it's dropped. */
export function transformVenue(v: KmVenue, city: CityContext, now: Date): KmVenueOut | KmDropped {
  const ids = kmIds(city);
  const name = clean(v.name);
  const lat = Number(v.location?.lat);
  const lng = Number(v.location?.lon);
  const vid = ids.venue(v.id);
  const courts: Resource[] = [];
  const rules: SlotRule[] = [];
  const notes: string[] = [];
  const reasons: string[] = [];
  for (const p of v.properties ?? []) {
    // A court can list several sports ("Go Carting", "Paintball"); the one it's named after wins, else the first.
    const listed = (p.sports ?? []).map((x) => x.name ?? "");
    const sportName = listed.find((n) => n && (p.name ?? "").toLowerCase().includes(n.toLowerCase())) ?? listed[0] ?? "";
    const sport = SPORT[sportName.toLowerCase()];
    if (!sport) {
      reasons.push(`${clean(p.name)}: sport "${sportName || "none"}" isn't one we list`);
      continue;
    }
    const parse = (kind: string): Grid[] =>
      (v.slots?.[`${p.id}:${kind}`] ?? [])
        .map((s) => ({ from: minsOf(s.startTime), to: s.endTime === "00:00" || s.endTime === "23:59" ? 1440 : minsOf(s.endTime), price: Number(s.specialPrice || s.price) }))
        // Slots straddling midnight belong to the previous day's late session; the model keeps one window per day.
        .filter((s) => s.from >= 300 && s.to > s.from);
    let wk = parse("weekday");
    let we = parse("weekend");
    if (!wk.length && !we.length) {
      // No slot grid on the sample dates: build one from the listed hours and min/max price, evenings dearer.
      const len = Math.max(30, p.minDurationPolicy || 60);
      const open = minsOf(v.startTime ?? "06:00");
      const end = v.endTime ? minsOf(v.endTime) : 1440;
      const close = end <= open || end >= 1439 ? 1440 : end;
      const lo = Number(v.minPrice) || 0;
      const hi = Number(v.maxPrice) || lo;
      if (!lo || close <= open) {
        reasons.push(`${clean(p.name)}: no slots on KheloMore and no listed ${!lo ? "price" : "hours"}`);
        continue;
      }
      const grid = (eveningFrom: number) => {
        const out: Grid[] = [];
        for (let t = Math.max(open, 300); t + len <= close; t += len) out.push({ from: t, to: t + len, price: t >= eveningFrom ? hi : lo });
        return out;
      };
      wk = grid(17 * 60);
      we = grid(hi > lo ? open : 1440);
      notes.push(`no slots on KheloMore, hours/prices from listing: ${clean(p.name)}`);
    }
    if (!wk.length && !we.length) {
      reasons.push(`${clean(p.name)}: no usable slots`);
      continue;
    }
    const all = [...wk, ...we];
    const len = all[0].to - all[0].from;
    const hourly = (s: Grid) => Math.round((s.price * 60) / (s.to - s.from));
    const base = Math.min(...(wk.length ? wk : we).map(hourly));
    const peak = Math.max(...all.map(hourly));
    const window = (list: Grid[], days: number[]) => {
      const hot = list.filter((s) => hourly(s) === peak);
      return peak > base && hot.length ? [{ days, fromMins: hot[0].from, toMins: hot.at(-1)!.to }] : [];
    };
    const rid = ids.resource(p.id);
    courts.push({
      id: rid,
      venueId: vid,
      name: clean(p.name),
      sport,
      // Court names say it best ("Karna (open)", "Arjuna (Shed)"); otherwise an upper floor, a mall or a hall means a roof.
      // "Ground floor" alone doesn't.
      indoor: /\bopen\b|outdoor/i.test(p.name)
        ? false
        : INDOOR.has(sport) ||
          /\b(shed|covered|indoor)\b/i.test(p.name) ||
          (sport === "pickleball" && /\b(\d+(st|nd|rd|th)|first|second|third|top|upper) floor\b|\bmall\b|\bhall\b|\bdome\b/i.test(`${v.addressLine1} ${name}`)),
      surface: clean(p.dimension) || "Standard",
      slotLengthMins: len,
      capacity: p.capacity || 4,
    });
    rules.push({
      id: ids.rule(rid),
      resourceId: rid,
      openMins: Math.min(...all.map((s) => s.from)),
      closeMins: Math.max(...all.map((s) => s.to)),
      minMins: Math.max(len, p.minDurationPolicy || len),
      maxMins: 180,
      bufferMins: 0,
      advanceDays: Math.min(30, Math.max(1, p.advancedBookingDays || 14)),
      priceBase: base,
      pricePeak: peak,
      peak: [...window(wk, [1, 2, 3, 4, 5]), ...window(we, [0, 6])],
    });
  }
  if (!courts.length) return { sourceId: v.id, name, reasons: reasons.length ? ["no bookable courts", ...reasons] : ["no bookable courts (no courts listed)"] };
  for (const r of reasons) notes.push(`court skipped: ${r}`);

  const sports = [...new Set(courts.map((c) => c.sport))];
  const sportWords = sports.map((s) => SPORT_NAME[s]);
  const sportText = sportWords.length > 1 ? `${sportWords.slice(0, -1).join(", ")} and ${sportWords.at(-1)}` : sportWords[0];
  const area = areaFor(city, lat, lng, `${v.addressLine1 ?? ""} ${v.locality ?? ""} ${v.subLocality ?? ""}`);
  const areaName = area?.name ?? city.name;
  const hours = `${fmtHour(v.startTime ?? "06:00")} – ${fmtHour(v.endTime ?? "23:00")}`;
  const things = [...htmlText(v.tandc), ...htmlText(v.thingstoremember), ...(v.cancellationPolicy ?? []).map((c) => clean(c.description))].filter(
    (t, i, a) => t.length > 3 && a.indexOf(t) === i,
  );
  const about = htmlText(v.aboutDetail).join("\n\n");
  const minLen = Math.min(...courts.map((c) => c.slotLengthMins));
  const host = hostFor(city, name, "venue", `https://www.khelomore.com/sports-venues/${city.slug}/${slugify(name)}/${v.id}`, now);
  const venue: Venue = {
    id: vid,
    hostId: host.id,
    cityId: city.id,
    areaId: area?.id ?? "",
    templateId: minLen <= 30 ? "tpl_court_30" : "tpl_court_60",
    slug: `${slugify(name)}-${slugify(areaName)}`.slice(0, 70),
    name,
    summary: `${sportText[0].toUpperCase()}${sportText.slice(1)} in ${areaName}. Book in ${minLen}-minute slots.`,
    description:
      about || `${name} has ${courts.length} ${courts.length === 1 ? "court" : "courts"} for ${sportText}, open ${hours}.` + (v.addressLine1 ? `\n\nFind it at ${clean(v.addressLine1)}.` : ""),
    media: [v.mainImageURL, ...(v.imageURLs ?? [])].filter((u, i, a): u is string => !!u && a.indexOf(u) === i).slice(0, 5),
    address: clean([v.addressLine1, v.addressLine2].filter(Boolean).join(", ")) || `${name}, ${v.locality}, ${city.name}`,
    lat,
    lng,
    amenities: (v.amenities ?? []).map((a) => clean(a.name)).filter(Boolean),
    hoursLabel: hours,
    sports,
    thingsToKnow: things.slice(0, 8),
    featuredRank: null,
    status: "live",
  };
  return { sourceId: v.id, host, venue, resources: courts, rules, phone: clean(v.phone) || null, bookingCount: v.bookingCount ?? 0, notes, hours: { open: v.startTime ?? null, close: v.endTime ?? null } };
}

export const isDropped = (x: KmVenueOut | KmDropped): x is KmDropped => "reasons" in x;

/**
 * Every venue in a snapshot. Venue slugs are made unique within the batch (as build.mjs does);
 * uniqueness against the database is the apply step's job. Featured ranks are left null.
 */
export function transformVenues(snap: Pick<KmSnapshot, "venues" | "crawledAt">, city: CityContext): { venues: KmVenueOut[]; dropped: KmDropped[] } {
  const now = new Date(snap.crawledAt);
  const venues: KmVenueOut[] = [];
  const dropped: KmDropped[] = [];
  const seen = new Set<number>();
  for (const v of snap.venues) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    const out = transformVenue(v, city, now);
    if (isDropped(out)) dropped.push(out);
    else venues.push(out);
  }
  for (const v of venues) {
    const dupes = venues.filter((x) => x.venue.slug === v.venue.slug);
    if (dupes.length > 1) dupes.forEach((x, i) => i > 0 && (x.venue.slug = `${x.venue.slug}-${i + 1}`));
  }
  return { venues, dropped };
}

// ---------------------------------------------------------------------------
// Tournaments → listings (build.mjs's addListing for KheloMore events)
// ---------------------------------------------------------------------------

export interface KmEventOut {
  sourceId: number;
  name: string;
  host: Omit<Host, "slug">;
  listing: Listing;
  sessions: Session[];
  tickets: TicketType[];
}
export interface KmEventSkipped {
  sourceId: number;
  name: string;
  reason: string;
}

export function transformEvent(e: KmEvent, city: CityContext, now: Date): KmEventOut | KmEventSkipped {
  const ids = kmIds(city);
  const key = `khelomore/event/${e.id}`;
  const title = titleCase(e.name);
  if (!e.startDate) return { sourceId: e.id, name: title, reason: "no start date" };
  // KheloMore leaves times blank on some events (a league with only a start date): fall back to the whole day.
  const start = istAt(e.startDate.slice(0, 10), e.startTime || "09:00");
  const end = istAt((e.endDate || e.startDate).slice(0, 10), e.endTime || "23:00");
  if (new Date(end) <= now) return { sourceId: e.id, name: title, reason: "already ended" };
  const offers = (e.tickets ?? [])
    .filter((t) => t.isActive)
    .map((t) => ({ name: t.name, price: t.disPrice || t.price, description: clean(t.description), soldOut: t.availableTicketCount === 0 }));
  if (!offers.some((o) => o.price || o.price === 0)) return { sourceId: e.id, name: title, reason: "no ticket prices on KheloMore" };

  const things = [...htmlText(e.termsAndCondition), ...htmlText(e.cancellationPolicy)];
  if (e.registrationEndDate) things.unshift(`Registrations close on ${new Date(e.registrationEndDate).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}`);
  const host = hostFor(city, clean(e.venueName) || clean(e.hostName), "organiser", null, now);
  const id = ids.listing(key);
  const desc = paragraphs(htmlText(e.description).join("\n\n")) || title;
  const address = clean([e.address, e.area].filter(Boolean).join(", "));
  const lat = Number(e.latitude) || 0;
  const lng = Number(e.longitude) || 0;
  const area = areaFor(city, lat, lng, address);
  const listing: Listing = {
    id,
    hostId: host.id,
    cityId: city.id,
    areaId: area?.id ?? "",
    categoryId: "cat_competitions",
    subcategoryId: "cat_competitions_tournaments",
    templateId: "tpl_competition",
    slug: `${slugify(title).slice(0, 60)}-${hash(key, 4)}`,
    title,
    summary: summaryOf(desc, 150),
    description: desc,
    media: (e.coverImageUrls ?? []).filter(Boolean).slice(0, 4),
    venueName: clean(e.venueName),
    address,
    lat: lat || city.lat,
    lng: lng || city.lng,
    ageLimit: e.minAge ? `${e.minAge}+` : "All ages",
    languages: [],
    tags: ["tournaments", "competitions", "khelomore"],
    thingsToKnow: things.slice(0, 8),
    externalUrl: "https://www.khelomore.com/events/explore-events",
    status: "live",
    featuredRank: null,
    formFields: [],
    createdAt: ist(now.toISOString()),
    reviewNote: null,
    visibility: "public",
    shareToken: null,
    inviteOnly: false,
  };
  const sessions: Session[] = [{ id: `s_${cityPrefix(city)}_${hash(key)}_1`, listingId: id, startsAt: start, endsAt: end, capacity: 500, sold: 0, label: "Show" }];
  const seen = new Map<string, (typeof offers)[number]>();
  for (const o of offers) {
    const n = clean(o.name) || "Entry";
    if (!o.price && o.price !== 0) continue;
    if (!seen.has(n) || (seen.get(n)!.soldOut && !o.soldOut)) seen.set(n, { ...o, name: n });
  }
  const tickets: TicketType[] = [...seen.values()]
    .sort((a, b) => a.price - b.price)
    .map((t, i) => ({
      id: `t_${cityPrefix(city)}_${hash(key)}_${i + 1}`,
      listingId: id,
      sessionId: null,
      name: titleCase(t.name),
      description: t.description ?? "",
      price: Math.round(Number(t.price)),
      qty: 200,
      sold: t.soldOut ? 200 : 0,
      perOrderMax: 10,
      isPass: false,
      ...STANDARD_TICKET,
    }));
  return { sourceId: e.id, name: title, host, listing, sessions, tickets };
}

export const isSkippedEvent = (x: KmEventOut | KmEventSkipped): x is KmEventSkipped => "reason" in x;
