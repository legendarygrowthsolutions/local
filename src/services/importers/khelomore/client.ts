/**
 * KheloMore (khelomore.com) public GraphQL client and city crawl: sports venues near a city with their
 * courts ("properties") and a weekday + weekend slot grid, plus tournaments in that city.
 *
 * The web app talks to a public GraphQL endpoint; the queries are trimmed copies of the ones its bundle
 * sends (same as scripts/crawl/khelomore.mjs). Polite by default: one request at a time, a short pause
 * between venues, timeouts, and a few retries with backoff on network errors, 429 and 5xx.
 *
 * Pure (no database): `fetch`, `sleep` and `now` are injectable so tests never touch the network.
 */
import type { KmEvent, KmFailure, KmSnapshot, KmSlot, KmVenue } from "./transform";

export const VENUES_API = "https://www.khelomore.com/sports-venues/api/";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

export interface KmClientOptions {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Per request (default 20 s). */
  timeoutMs?: number;
  /** Extra attempts after the first (default 2). */
  retries?: number;
  /** Used for the Referer header. */
  citySlug?: string;
}

export class KmError extends Error {
  constructor(
    message: string,
    public retryable: boolean,
  ) {
    super(message);
  }
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function kmClient(opts: KmClientOptions = {}) {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const retries = opts.retries ?? 2;

  async function once<T>(operationName: string, query: string, variables: unknown): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(VENUES_API, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": UA,
          origin: "https://www.khelomore.com",
          referer: `https://www.khelomore.com/sports-venues/${opts.citySlug ?? "nagpur"}`,
          // The API rejects requests without the web app's name/version headers.
          "x-km-app-name": " PNP2",
          "x-km-app-version": "1.0",
        },
        body: JSON.stringify({ operationName, query, variables }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new KmError(`${operationName}: ${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message}`, true);
    }
    if (res.status === 429 || res.status >= 500) throw new KmError(`${operationName}: HTTP ${res.status}`, true);
    if (!res.ok) throw new KmError(`${operationName}: HTTP ${res.status}`, false);
    let json: { data?: T; errors?: { message: string }[] };
    try {
      json = await res.json();
    } catch {
      throw new KmError(`${operationName}: response wasn't JSON`, true);
    }
    if (json.errors?.length) throw new KmError(`${operationName}: ${json.errors[0].message}`, false);
    if (!json.data) throw new KmError(`${operationName}: empty response`, true);
    return json.data;
  }

  /** One GraphQL call, retried with backoff (1 s, 3 s…) when the failure looks transient. */
  async function gql<T>(operationName: string, query: string, variables: unknown): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await once<T>(operationName, query, variables);
      } catch (e) {
        if (!(e instanceof KmError) || !e.retryable || attempt >= retries) throw e;
        await sleep(1000 * 3 ** attempt);
      }
    }
  }

  return { gql, sleep };
}
export type KmClient = ReturnType<typeof kmClient>;

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const AVAILABLE = `query availableVenues($input: SearchRequest) {
  availableVenues(input: $input) { data { meta { recordCount page } results { id name cityName } } }
}`;

// Takes the ids as an untyped variable (as the web app does).
const VENUE = `query Venues {
  venues {
    id name aboutDetail addressLine1 addressLine2 locality subLocality cityName pinCode overallRating numberOfRatings
    startTime endTime maxPrice minPrice phone tandc thingstoremember active status bookingCount
    location { lat lon } imageURLs mainImageURL amenities { name } tags { name } highLight { name }
    properties { id name capacity minCapacity dimension minDurationPolicy advancedBookingDays sports { name } }
    cancellationPolicy { policyName cancellationAmount minutesToTimeSlot description }
  }
}`;

const SLOTS = `query TimeSlots($propertyId: Int!, $date: String!, $timeslotType: String) {
  timeSlots(propertyId: $propertyId, date: $date, timeslotType: $timeslotType) {
    startTime endTime price discountedPrice specialPrice status isPopulerSlot
  }
}`;

const EVENTS = `query getListOfEvents($input: EventFilter) { getListOfEvents(input: $input) { count eventList { id } } }`;
const EVENT = `query getEventDetailById($id: Int) {
  getEventDetailById(id: $id) {
    id name description sportName venueName startDate endDate registrationStartDate registrationEndDate startTime endTime
    difficultyLevel minAge maxAge address subArea area city state pinCode latitude longitude termsAndCondition
    cancellationPolicy active status coverImageUrls galleryImageUrls hostName hostDescription perks amenities activityEvent
  }
}`;
const TICKETS = `query getListOfEventsTicketByEventId($id: Int) {
  getListOfEventsTicketByEventId(id: $id) { id name description eventTicketType teamSize price disPrice isFree totalTicketCount availableTicketCount isActive }
}`;

/** Next Wednesday and Saturday after `now` (weekday and weekend price grids). */
export function sampleDates(now = new Date()) {
  const pick = (wd: number) => {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() + 1 + ((wd - d.getUTCDay() - 1 + 7) % 7));
    return d.toISOString().slice(0, 10);
  };
  return { weekday: pick(3), weekend: pick(6) };
}

// ---------------------------------------------------------------------------
// Crawl
// ---------------------------------------------------------------------------

export interface CrawlProgress {
  step: "listing" | "venues" | "events" | "done";
  done: number;
  total: number;
}

export interface CrawlOptions extends KmClientOptions {
  city: { slug: string; name: string; lat: number; lng: number };
  now?: Date;
  /** Pause between venues (default 150 ms, as the CLI). */
  delayMs?: number;
  /** Also scan KheloMore's event lists for this city's tournaments (default true). */
  events?: boolean;
  /** KheloMore's internal city ids to scan for events (default 0–120: its list API filters by those). */
  eventCityIds?: number[];
  onProgress?: (p: CrawlProgress) => void | Promise<void>;
}

/** Every venue near the city (KheloMore's city name must match ours), its courts and slot grids, and its tournaments. */
export async function crawlCity(opts: CrawlOptions): Promise<KmSnapshot> {
  const { gql, sleep } = kmClient({ ...opts, citySlug: opts.city.slug });
  const now = opts.now ?? new Date();
  const dates = sampleDates(now);
  const cityName = opts.city.name.toLowerCase();
  const failures: KmFailure[] = [];
  const progress = async (p: CrawlProgress) => opts.onProgress?.(p);

  // 1. Venue ids near the city, paged.
  const ids: number[] = [];
  for (let page = 1; page < 20; page++) {
    await progress({ step: "listing", done: page - 1, total: 0 });
    const d = await gql<{ availableVenues: { data: { meta: { recordCount: number }; results: { id: number; cityName: string | null }[] } } }>(
      "availableVenues",
      AVAILABLE,
      { input: { date: dates.weekday, page, location: { lat: String(opts.city.lat), lon: String(opts.city.lng) }, sortBy: "radius", sortOrder: "asc" } },
    );
    const { meta, results } = d.availableVenues.data;
    ids.push(...results.filter((v) => v.cityName?.toLowerCase() === cityName).map((v) => v.id));
    if (!results.length || page * 20 >= meta.recordCount) break;
  }
  const unique = [...new Set(ids)];

  // 2. Venue details and slot grids.
  const venues: KmVenue[] = [];
  for (const [i, id] of unique.entries()) {
    await progress({ step: "venues", done: i, total: unique.length });
    let v: KmVenue | undefined;
    try {
      [v] = (await gql<{ venues: KmVenue[] | null }>("Venues", VENUE, { ids: [id] })).venues ?? [];
    } catch (e) {
      failures.push({ venueId: id, step: "venue", error: (e as Error).message });
      continue;
    }
    if (!v) continue;
    v.slots = {};
    for (const p of v.properties ?? []) {
      for (const [kind, date] of Object.entries(dates)) {
        try {
          const s = await gql<{ timeSlots: KmSlot[] | null }>("TimeSlots", SLOTS, { propertyId: p.id, date, timeslotType: null });
          v.slots[`${p.id}:${kind}`] = s.timeSlots ?? [];
        } catch (e) {
          // As the CLI: an empty grid. Recorded so the review doesn't read it as "no slots".
          v.slots[`${p.id}:${kind}`] = [];
          failures.push({ venueId: id, step: "slots", error: `${p.name} (${kind}): ${(e as Error).message}` });
        }
      }
    }
    venues.push(v);
    await sleep(opts.delayMs ?? 150);
  }

  // 3. Tournaments. The list API filters by an internal city id, so scan them and keep this city's.
  const events: KmEvent[] = [];
  if (opts.events !== false) {
    const cityIds = opts.eventCityIds ?? Array.from({ length: 121 }, (_, i) => i);
    const seen = new Set<number>();
    const mentions = (x: unknown) => JSON.stringify(x ?? "").toLowerCase().includes(cityName);
    for (const [i, city] of cityIds.entries()) {
      await progress({ step: "events", done: i, total: cityIds.length });
      for (const activity of [false, true]) {
        const d = await gql<{ getListOfEvents: { eventList: { id: number }[] | null } | null }>("getListOfEvents", EVENTS, {
          input: { city, searchKey: "", sports: [], hostId: null, activity },
        }).catch(() => null);
        for (const { id } of d?.getListOfEvents?.eventList ?? []) {
          if (seen.has(id)) continue;
          seen.add(id);
          try {
            const e = (await gql<{ getEventDetailById: KmEvent | null }>("getEventDetailById", EVENT, { id })).getEventDetailById;
            if (!e || !mentions([e.city, e.address, e.area])) continue;
            e.tickets = (await gql<{ getListOfEventsTicketByEventId: KmEvent["tickets"] | null }>("getListOfEventsTicketByEventId", TICKETS, { id })).getListOfEventsTicketByEventId ?? [];
            events.push(e);
          } catch (err) {
            failures.push({ venueId: null, step: "events", error: `event ${id}: ${(err as Error).message}` });
          }
        }
      }
    }
  }
  await progress({ step: "done", done: venues.length, total: unique.length });
  return { source: "khelomore.com", crawledAt: now.toISOString(), sampleDates: dates, venues, events, failures };
}
