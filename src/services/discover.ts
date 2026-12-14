import { platformOffers } from "@/lib/events/offers";
import { EVENTS_SLUG, onCategoryPage, shownUnderEvents } from "@/lib/event-groups";
import { khelomoreCityUrl, sportsBookedElsewhere } from "@/lib/sports-booking";
import "server-only";
import { isBookableByLink, isPublic } from "./visibility";
import { isUnlocked, passwordRequired } from "./private-access";
import { canOperate, isStandalone } from "./organiser";
import type { CardKind, City, HomePayload, HomeRail, HostProfile, ListingCard, ListingDetail, Paginated, Resource, SlotRule, User, Venue, VenueDetail } from "@/contracts";
import { repo } from "@/repositories";
import { addDays, fromISO, todayIST, weekdayOf } from "@/lib/time";
import { listingCard, venueCard, type CardContext } from "./cards";
import { loadInventory } from "./inventory";
import { notFound } from "./errors";
import { rentsGear, type PlayBandId } from "@/lib/sports/themes";
import { freeStartsByVenue } from "./sport-times";

export type WhenFilter = "today" | "tomorrow" | "weekend" | "week" | (string & {});
export type PriceFilter = "free" | "under-500" | "500-1500" | "1500-plus";
export type SortKey = "relevance" | "soonest" | "price-low" | "price-high" | "newest";

export type SearchResult = Paginated<ListingCard> & { facets: { event: number; venue: number } };

export interface SearchParams {
  city: string;
  category?: string;
  sub?: string;
  when?: WhenFilter;
  price?: PriceFilter;
  area?: string;
  sort?: SortKey;
  q?: string;
  /** "event" | "venue": the search screen's All / Events / Courts tabs */
  kind?: CardKind;
  /** Price range in rupees (inclusive); free listings count as ₹0 */
  min?: number;
  max?: number;
  /** Sports only: a court free in this time-of-day band today (or tomorrow once it has passed). */
  time?: PlayBandId;
  /** Sports only: a covered court, gear on rent, cheaper off-peak hours. */
  covered?: boolean;
  gear?: boolean;
  offpeak?: boolean;
  page?: number;
  pageSize?: number;
}

async function cityOr404(slug: string): Promise<City> {
  const c = await repo.cities.bySlug(slug);
  if (!c || !c.active) throw notFound("City not found");
  return c;
}

async function cardContext(city: City): Promise<CardContext> {
  const [categories, areas, templates] = await Promise.all([
    repo.categories.list(),
    repo.areas.listByCity(city.id),
    repo.templates.list(),
  ]);
  return { citySlug: city.slug, categories, areas, templates };
}

/** Every bookable thing in a city as cards, with the dates each one runs on. */
export async function allCards(city: City, now = new Date()) {
  const ctx = await cardContext(city);
  const [allListings, allVenues, hosts] = await Promise.all([repo.listings.listLive(city.id), repo.venues.listLive(city.id), repo.hosts.list()]);
  // Suspended hosts' listings disappear from discovery.
  const approved = new Set(hosts.filter((h) => h.status === "approved").map((h) => h.id));
  const listings = allListings.filter((l) => approved.has(l.hostId));
  const venues = allVenues.filter((v) => approved.has(v.hostId));
  const inv = await loadInventory(listings, now);
  const resources = await repo.venues.resources(venues.map((v) => v.id));
  const rules = await repo.venues.slotRules(resources.map((r) => r.id));

  const entries: {
    card: ListingCard;
    dates: Set<string> | "always";
    featuredRank: number | null;
    hostId: string;
    createdAt: string;
    text: string;
    areaSlug: string;
    subSlugs: string[];
    /** Venues only: the venue, its courts and their slot rules (for sports filters). */
    venue?: { v: Venue; courts: Resource[]; rules: SlotRule[] };
  }[] = [];
  for (const l of listings) {
    const i = inv.get(l.id)!;
    const card = listingCard(l, i, ctx, now);
    if (!card) continue;
    const sub = ctx.categories.find((c) => c.id === l.subcategoryId);
    entries.push({
      card,
      dates: new Set(i.upcoming.map((s) => fromISO(s.startsAt).ymd)),
      featuredRank: l.featuredRank,
      hostId: l.hostId,
      createdAt: l.createdAt,
      text: [l.title, l.summary, l.venueName, card.areaName, card.categoryLabel, sub?.name ?? "", ...l.tags].join(" ").toLowerCase(),
      areaSlug: ctx.areas.find((a) => a.id === l.areaId)?.slug ?? "",
      subSlugs: sub ? [sub.slug] : [],
    });
  }
  for (const v of venues) {
    const card = venueCard(v, resources, rules, ctx, now);
    entries.push({
      card,
      dates: "always",
      featuredRank: v.featuredRank,
      hostId: v.hostId,
      createdAt: "2026-01-01",
      text: [v.name, v.summary, card.areaName, "sports", "court", "turf", ...v.sports].join(" ").toLowerCase(),
      areaSlug: ctx.areas.find((a) => a.id === v.areaId)?.slug ?? "",
      subSlugs: v.sports,
      venue: { v, courts: resources.filter((r) => r.venueId === v.id), rules: rules.filter((r) => resources.some((c) => c.id === r.resourceId && c.venueId === v.id)) },
    });
  }
  return { entries, ctx };
}

function datesFor(when: WhenFilter | undefined, now = new Date()): Set<string> | null {
  if (!when) return null;
  const today = todayIST(now);
  if (when === "today") return new Set([today]);
  if (when === "tomorrow") return new Set([addDays(today, 1)]);
  if (when === "week") return new Set(Array.from({ length: 7 }, (_, i) => addDays(today, i)));
  if (when === "weekend") {
    const out = new Set<string>();
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, i);
      const wd = weekdayOf(d);
      if (wd === 6 || wd === 0 || (wd === 5 && i < 6)) out.add(d);
    }
    return out;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return new Set([when]);
  return null;
}

function priceMatch(card: ListingCard, price?: PriceFilter) {
  if (!price) return true;
  const p = card.priceFrom;
  switch (price) {
    case "free":
      return p === null;
    case "under-500":
      return p === null || p < 500;
    case "500-1500":
      return p !== null && p >= 500 && p <= 1500;
    case "1500-plus":
      return p !== null && p > 1500;
  }
}

export async function searchListings(params: SearchParams, now = new Date()): Promise<SearchResult> {
  const city = await cityOr404(params.city);
  const { entries } = await allCards(city, now);
  const dates = datesFor(params.when, now);
  const q = params.q?.trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];

  let rows = entries.filter((e) => {
    if (params.category && !onCategoryPage(e.card.categorySlug, params.category)) return false;
    if (params.sub && !e.subSlugs.includes(params.sub)) return false;
    if (params.area && e.areaSlug !== params.area) return false;
    if (dates && e.dates !== "always" && ![...e.dates].some((d) => dates.has(d))) return false;
    if (!priceMatch(e.card, params.price)) return false;
    const p = e.card.priceFrom ?? 0;
    if (params.min !== undefined && p < params.min) return false;
    if (params.max !== undefined && p > params.max) return false;
    if (terms.length && !terms.every((t) => e.text.includes(t))) return false;
    if (params.covered || params.gear || params.offpeak) {
      if (!e.venue) return false;
      const courts = e.venue.courts.filter((c) => !params.sub || c.sport === params.sub);
      if (params.covered && !courts.some((c) => c.indoor)) return false;
      if (params.gear && !rentsGear(e.venue.v)) return false;
      if (params.offpeak && !e.venue.rules.some((r) => courts.some((c) => c.id === r.resourceId) && r.pricePeak > r.priceBase)) return false;
    }
    return true;
  });
  // A court free in the chosen band: only venues with one, soonest first.
  let freeAt: Map<string, number> | null = null;
  if (params.time) {
    const venues = rows.filter((r) => r.venue).map((r) => r.venue!);
    const free = await freeStartsByVenue(venues, params.sub, now);
    freeAt = new Map();
    for (const [id, bands] of free) {
      const f = bands[params.time];
      if (f) freeAt.set(id, Date.parse(f.startsAt));
    }
    rows = rows.filter((r) => freeAt!.has(r.card.id));
  }
  // Tab counts ignore the kind filter itself.
  const facets = { event: rows.filter((r) => r.card.kind === "event").length, venue: rows.filter((r) => r.card.kind === "venue").length };
  if (params.kind) rows = rows.filter((r) => r.card.kind === params.kind);

  const sort: SortKey | "free-soonest" = params.sort ?? (freeAt ? "free-soonest" : "relevance");
  const soon = (c: ListingCard) => c.startsAt ?? "9999";
  const price = (c: ListingCard) => c.priceFrom ?? 0;
  rows = rows.sort((a, b) => {
    switch (sort) {
      case "soonest":
        return soon(a.card).localeCompare(soon(b.card));
      case "price-low":
        return price(a.card) - price(b.card);
      case "price-high":
        return price(b.card) - price(a.card);
      case "newest":
        return b.createdAt.localeCompare(a.createdAt);
      case "free-soonest":
        return freeAt!.get(a.card.id)! - freeAt!.get(b.card.id)! || (a.featuredRank ?? 99) - (b.featuredRank ?? 99) || a.card.title.localeCompare(b.card.title);
      default: {
        const fa = a.featuredRank ?? 99;
        const fb = b.featuredRank ?? 99;
        if (fa !== fb) return fa - fb;
        if (a.card.kind !== b.card.kind && !params.category) return a.card.kind === "event" ? -1 : 1;
        return soon(a.card).localeCompare(soon(b.card));
      }
    }
  });

  const pageSize = params.pageSize ?? 12;
  const page = Math.max(1, params.page ?? 1);
  const items = rows.slice((page - 1) * pageSize, page * pageSize).map((r) => r.card);
  return { items, page, pageSize, total: rows.length, hasMore: page * pageSize < rows.length, facets };
}

/** Featured events in admin order (Admin → Homepage), for the Explore start screen. */
export async function getFeaturedEvents(citySlug: string, limit = 4, now = new Date()): Promise<ListingCard[]> {
  const city = await cityOr404(citySlug);
  const { entries } = await allCards(city, now);
  return entries
    .filter((e) => e.featuredRank !== null && e.card.kind === "event")
    .sort((a, b) => a.featuredRank! - b.featuredRank!)
    .slice(0, limit)
    .map((e) => e.card);
}

/** Explore start screen: the featured events, or when nothing is featured, the events starting soonest. */
export async function getSearchStart(citySlug: string, limit = 4, now = new Date()): Promise<{ featured: boolean; items: ListingCard[] }> {
  const featured = await getFeaturedEvents(citySlug, limit, now);
  if (featured.length) return { featured: true, items: featured };
  const city = await cityOr404(citySlug);
  const { entries } = await allCards(city, now);
  const soonest = entries
    .filter((e) => e.card.kind === "event" && e.card.startsAt)
    .sort((a, b) => a.card.startsAt!.localeCompare(b.card.startsAt!))
    .slice(0, limit)
    .map((e) => e.card);
  return { featured: false, items: soonest };
}

export async function getHome(citySlug: string, user: User | null, now = new Date()): Promise<HomePayload> {
  const city = await cityOr404(citySlug);
  const { entries, ctx } = await allCards(city, now);
  const events = entries.filter((e) => e.card.kind === "event");
  const venues = entries.filter((e) => e.card.kind === "venue");
  const bySoon = (a: (typeof entries)[number], b: (typeof entries)[number]) => (a.card.startsAt ?? "").localeCompare(b.card.startsAt ?? "");

  const featured = entries
    .filter((e) => e.featuredRank !== null && e.card.kind === "event")
    .sort((a, b) => a.featuredRank! - b.featuredRank!)
    .map((e) => e.card);

  const weekend = datesFor("weekend", now)!;
  const today = todayIST(now);
  const week = datesFor("week", now)!;
  const rails: HomeRail[] = [];

  const inWeekend = events.filter((e) => [...(e.dates as Set<string>)].some((d) => weekend.has(d))).sort(bySoon).map((e) => e.card);
  const push = (r: Omit<HomeRail, "items">, items: ListingCard[]) => {
    if (items.length >= 2) rails.push({ ...r, items: items.slice(0, 10) });
  };

  // First rail for anyone who follows hosts: their events (soonest first), then their venues. One card is enough.
  const followed = new Set(user?.following ?? []);
  if (followed.size) {
    const mine = entries.filter((e) => followed.has(e.hostId));
    const items = [...mine.filter((e) => e.card.kind === "event").sort(bySoon), ...mine.filter((e) => e.card.kind === "venue")].map((e) => e.card);
    if (items.length) rails.push({ id: "following", title: "From hosts you follow", subtitle: "New dates and drops from the people you follow", layout: "carousel", items: items.slice(0, 10) });
  }

  push(
    { id: "play", title: "Play near you", subtitle: "Courts and turfs you can book right now", href: `/${city.slug}/sports`, layout: "carousel" },
    venues.sort((a, b) => (a.featuredRank ?? 99) - (b.featuredRank ?? 99)).map((e) => e.card),
  );
  const interest = user?.interests?.[0];
  if (interest) {
    const cat = ctx.categories.find((c) => c.slug === interest);
    if (cat) {
      const parent = ctx.categories.find((c) => c.id === cat.parentId);
      push(
        { id: "because", title: `Because you like ${cat.name.toLowerCase()}`, href: parent ? `/${city.slug}/${parent.slug}/${cat.slug}` : undefined, layout: "carousel" },
        entries.filter((e) => e.subSlugs.includes(interest)).sort(bySoon).map((e) => e.card),
      );
    }
  }
  push(
    { id: "today", title: "Still on today", href: `/${city.slug}/search?when=today`, layout: "carousel" },
    events.filter((e) => (e.dates as Set<string>).has(today)).sort(bySoon).map((e) => e.card),
  );
  push(
    { id: "free", title: "Free this week", subtitle: "No tickets, no excuses", href: `/${city.slug}/search?price=free&when=week`, layout: "carousel" },
    events.filter((e) => e.card.priceFrom === null && [...(e.dates as Set<string>)].some((d) => week.has(d))).sort(bySoon).map((e) => e.card),
  );
  // One rail per event genre that has enough on, then days out.
  const eventsCat = ctx.categories.find((c) => c.slug === "events" && c.parentId === null);
  const GENRE_TITLES: Record<string, string> = { music: "Live music", comedy: "Stand-up & comedy", theatre: "Plays & storytelling", festivals: "Festive events", "open-mics": "Open mics & poetry" };
  for (const sub of ctx.categories.filter((c) => c.parentId === eventsCat?.id).sort((a, b) => a.sort - b.sort)) {
    push(
      { id: `genre-${sub.slug}`, title: GENRE_TITLES[sub.slug] ?? sub.name, href: `/${city.slug}/events/${sub.slug}`, layout: "carousel" },
      events.filter((e) => e.subSlugs.includes(sub.slug)).sort(bySoon).map((e) => e.card),
    );
  }
  push(
    { id: "activities", title: "Days out", subtitle: "Water parks, arcades and trampolines", href: `/${city.slug}/activities`, layout: "carousel" },
    events.filter((e) => e.card.categorySlug === "activities").map((e) => e.card),
  );
  push(
    { id: "workshops", title: "Learn something new", subtitle: "Workshops worth a weekend morning", href: `/${city.slug}/workshops`, layout: "carousel" },
    events.filter((e) => e.card.categorySlug === "workshops").sort(bySoon).map((e) => e.card),
  );
  push(
    { id: "exhibitions", title: "Exhibitions on now", href: `/${city.slug}/exhibitions`, layout: "carousel" },
    events.filter((e) => e.card.categorySlug === "exhibitions").map((e) => e.card),
  );
  push(
    { id: "compete", title: "Compete", subtitle: "Quizzes, hackathons and tournaments", href: `/${city.slug}/competitions`, layout: "carousel" },
    events.filter((e) => e.card.categorySlug === "competitions").sort(bySoon).map((e) => e.card),
  );

  return {
    city,
    // Only categories with something on in this city.
    categories: ctx.categories.filter((c) => c.parentId === null && !c.hidden && entries.some((e) => e.card.categorySlug === c.slug)),
    featured,
    quickFilters: [
      { id: "weekend", label: "This weekend", href: `/${city.slug}/search?when=weekend`, items: inWeekend },
      { id: "today", label: "Today", href: `/${city.slug}/search?when=today`, items: events.filter((e) => (e.dates as Set<string>).has(today)).sort(bySoon).map((e) => e.card) },
      { id: "free", label: "Free", href: `/${city.slug}/search?price=free`, items: events.filter((e) => e.card.priceFrom === null).sort(bySoon).map((e) => e.card) },
      {
        id: "under-500",
        label: "Under ₹500",
        href: `/${city.slug}/search?price=under-500`,
        items: events.filter((e) => e.card.priceFrom !== null && e.card.priceFrom <= 500).sort(bySoon).map((e) => e.card),
      },
    ]
      .map((f) => ({ ...f, items: f.items.slice(0, 10) }))
      .filter((f) => f.items.length > 0),
    rails,
  };
}

export async function getListingDetail(citySlug: string, slug: string, now = new Date()): Promise<ListingDetail> {
  const city = await cityOr404(citySlug);
  const listing = await repo.listings.bySlug(city.id, slug);
  if (!listing || !(await isPublic(listing))) throw notFound("Listing not found");
  return buildListingDetail(city, listing.id, now);
}

/** `unlock` is the guest's proof for a password-protected private event (lib/private-unlock.ts readUnlock). */
export async function getListingDetailById(id: string, opts: { token?: string | null; unlock?: string | null; now?: Date } = {}): Promise<ListingDetail> {
  const now = opts.now ?? new Date();
  const listing = await repo.listings.byId(id);
  if (!listing) throw notFound("Listing not found");
  const host = listing.visibility === "private" ? await repo.hosts.byId(listing.hostId) : null;
  const privateOk = !!host && isBookableByLink(listing, host, opts.token);
  if (!privateOk && !(await isPublic(listing))) throw notFound("Listing not found");
  if (privateOk && !(await isUnlocked(listing, opts.unlock))) throw passwordRequired();
  const city = (await repo.cities.byId(listing.cityId))!;
  return buildListingDetail(city, id, now);
}

export type ShareLink = { state: "missing" } | { state: "locked"; listingId: string } | { state: "open"; detail: ListingDetail };

/**
 * What a private event's share link opens. "locked" means the event has a password and `unlock`
 * (the guest's proof) doesn't match it: nothing about the event is returned.
 */
export async function resolveShareLink(token: string, unlock: (listingId: string) => Promise<string | null> | string | null = () => null, now = new Date()): Promise<ShareLink> {
  const listing = await repo.listings.byShareToken(token);
  if (!listing || listing.visibility !== "private" || listing.status !== "live") return { state: "missing" };
  const host = await repo.hosts.byId(listing.hostId);
  if (!host || !canOperate(host)) return { state: "missing" };
  const proof = listing.hasPassword ? await unlock(listing.id) : null;
  if (!(await isUnlocked(listing, proof))) return { state: "locked", listingId: listing.id };
  return { state: "open", detail: await getListingDetailById(listing.id, { token, unlock: proof, now }) };
}

/** A private listing's detail, resolved by its share token. Null when the token matches nothing live, or the event is password-protected and `unlock` doesn't open it. */
export async function getListingByToken(token: string, now = new Date(), unlock: string | null = null): Promise<ListingDetail | null> {
  const r = await resolveShareLink(token, () => unlock, now);
  return r.state === "open" ? r.detail : null;
}

async function buildListingDetail(city: City, id: string, now: Date): Promise<ListingDetail> {
  const listing = (await repo.listings.byId(id))!;
  const ctx = await cardContext(city);
  const inv = (await loadInventory([listing], now)).get(listing.id)!;
  const card = listingCard(listing, inv, ctx, now);
  if (!card) throw notFound("This listing has ended");
  const [host, template] = await Promise.all([repo.hosts.byId(listing.hostId), repo.templates.byId(listing.templateId)]);
  const category = ctx.categories.find((c) => c.id === listing.categoryId)!;
  const subcategory = listing.subcategoryId ? ctx.categories.find((c) => c.id === listing.subcategoryId) ?? null : null;
  const area = ctx.areas.find((a) => a.id === listing.areaId)!;

  const similar = (await searchListings({ city: city.slug, category: category.slug, pageSize: 7 }, now)).items
    .filter((c) => c.id !== listing.id)
    .slice(0, 6);

  // Tickets sold elsewhere: one offer per platform the sync found the event on, plus the listing's own link.
  const offers =
    template!.bookingMode === "none"
      ? platformOffers(listing.externalUrl ? await repo.listingOffers.byListing(listing.id) : [], { url: listing.externalUrl ?? null, priceFrom: card.priceFrom, soldOut: card.urgency === "Sold out" })
      : [];

  return {
    offers,
    listing,
    card,
    host: host!,
    category,
    subcategory,
    area,
    city,
    template: template!,
    sessions: inv.upcoming,
    ticketTypes: inv.tickets,
    similar,
  };
}

export async function getVenueDetail(citySlug: string, slug: string, now = new Date()): Promise<VenueDetail> {
  const city = await cityOr404(citySlug);
  const venue = await repo.venues.bySlug(city.id, slug);
  if (!venue || venue.status !== "live" || (await repo.hosts.byId(venue.hostId))?.status !== "approved") throw notFound("Venue not found");
  return buildVenueDetail(city, venue.id, now);
}

export async function getVenueDetailById(id: string, now = new Date()): Promise<VenueDetail> {
  const venue = await repo.venues.byId(id);
  if (!venue || !(await isPublic(venue))) throw notFound("Venue not found");
  const city = (await repo.cities.byId(venue.cityId))!;
  return buildVenueDetail(city, id, now);
}

async function buildVenueDetail(city: City, id: string, now: Date): Promise<VenueDetail> {
  const venue = (await repo.venues.byId(id))!;
  const ctx = await cardContext(city);
  const resources = await repo.venues.resources([venue.id]);
  const rules = await repo.venues.slotRules(resources.map((r) => r.id));
  const [host, template] = await Promise.all([repo.hosts.byId(venue.hostId), repo.templates.byId(venue.templateId)]);
  const card = venueCard(venue, resources, rules, ctx, now);
  const similar = (await searchListings({ city: city.slug, category: "sports", pageSize: 8 }, now)).items
    .filter((c) => c.id !== venue.id)
    .slice(0, 6);
  const sports = venue.sports.map((s) => ctx.categories.find((c) => c.slug === s && c.parentId === "cat_sports")!).filter(Boolean);
  const sportSummaries = sports.map((s) => {
    const courts = resources.filter((r) => r.sport === s.slug);
    const prices = rules.filter((r) => courts.some((c) => c.id === r.resourceId)).map((r) => r.priceBase);
    return { slug: s.slug, name: s.name, courts: courts.length, priceFrom: prices.length ? Math.min(...prices) : card.priceFrom ?? 0 };
  });
  return {
    venue,
    card,
    host: host!,
    area: ctx.areas.find((a) => a.id === venue.areaId)!,
    city,
    template: template!,
    resources,
    sports,
    sportSummaries,
    priceFrom: card.priceFrom ?? 0,
    similar,
    bookingUrl: sportsBookedElsewhere() ? ((await repo.ratings.summaries("venue", venue.id)).find((r) => r.source === "khelomore")?.sourceUrl ?? khelomoreCityUrl(city.slug)) : null,
  };
}

/**
 * A host's public page: every live listing and venue they run, across cities, as cards.
 * Only approved hosts have a page; a host with nothing on sale still gets one (bio + follow).
 */
export async function getHostProfile(slug: string, now = new Date()): Promise<HostProfile> {
  const host = await repo.hosts.bySlug(slug);
  if (!host || host.status !== "approved" || isStandalone(host)) throw notFound("Host not found");
  const [allListings, allVenues, cities, followers] = await Promise.all([
    repo.listings.listByHost(host.id),
    repo.venues.listByHost(host.id),
    repo.cities.list(),
    repo.hosts.followerCounts([host.id]),
  ]);
  const live = new Set(cities.map((c) => c.id));
  const listings = allListings.filter((l) => l.status === "live" && l.visibility === "public" && live.has(l.cityId));
  const venues = allVenues.filter((v) => v.status === "live" && live.has(v.cityId));

  const events: ListingCard[] = [];
  const venueCards: ListingCard[] = [];
  const cityIds = [...new Set([...listings.map((l) => l.cityId), ...venues.map((v) => v.cityId)])];
  for (const cityId of cityIds) {
    const city = cities.find((c) => c.id === cityId)!;
    const ctx = await cardContext(city);
    const cityListings = listings.filter((l) => l.cityId === cityId);
    const inv = await loadInventory(cityListings, now);
    for (const l of cityListings) {
      const card = listingCard(l, inv.get(l.id)!, ctx, now);
      if (card) events.push(card);
    }
    const cityVenues = venues.filter((v) => v.cityId === cityId);
    const resources = await repo.venues.resources(cityVenues.map((v) => v.id));
    const rules = await repo.venues.slotRules(resources.map((r) => r.id));
    for (const v of cityVenues) venueCards.push(venueCard(v, resources, rules, ctx, now));
  }
  events.sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  venueCards.sort((a, b) => a.title.localeCompare(b.title));
  const seen = new Set([...events, ...venueCards].map((c) => c.href.split("/")[1]));
  const profileCities = cities.filter((c) => seen.has(c.slug)).sort((a, b) => Number(b.id === host.cityId) - Number(a.id === host.cityId));
  return { host, cities: profileCities, events, venues: venueCards, followers: followers.get(host.id) ?? 0 };
}

/**
 * A listing page (city, category, month…) is only worth indexing when it has at least this many
 * things on it. Below that it's thin content: the page still renders, but with noindex and out of
 * the sitemap.
 */
export const MIN_INDEXABLE = 5;

/** How many live cards each city/category/subcategory page shows, keyed by path. */
export async function cityPageCounts(city: City, now = new Date()) {
  const { entries, ctx } = await allCards(city, now);
  const counts = new Map<string, number>();
  const bump = (path: string) => counts.set(path, (counts.get(path) ?? 0) + 1);
  for (const e of entries) {
    bump(`/${city.slug}`);
    bump(`/${city.slug}/${e.card.categorySlug}`);
    // Meetups and activities are also listed on the Events page.
    if (shownUnderEvents(e.card.categorySlug)) bump(`/${city.slug}/${EVENTS_SLUG}`);
    for (const s of e.subSlugs) {
      const sub = ctx.categories.find((c) => c.slug === s && c.parentId !== null);
      const parent = sub && ctx.categories.find((c) => c.id === sub.parentId);
      if (parent && parent.slug === e.card.categorySlug) bump(`/${city.slug}/${parent.slug}/${s}`);
    }
  }
  return { counts, entries };
}

/** Whether a city/category/subcategory page clears the thin-content bar. */
export async function isIndexable(citySlug: string, path: string, now = new Date()) {
  const city = await repo.cities.bySlug(citySlug);
  if (!city || !city.active) return false;
  const { counts } = await cityPageCounts(city, now);
  return (counts.get(path) ?? 0) >= MIN_INDEXABLE;
}

/** A sitemap entry. `lastModified` (ISO) is set only where we know when the page's content changed. */
export interface SitemapPath {
  path: string;
  priority: number;
  lastModified?: string;
}

/** Latest of a set of ISO timestamps (undefined when none). */
export function latest(times: (string | null | undefined)[]): string | undefined {
  let best: string | undefined;
  for (const t of times) if (t && (!best || new Date(t) > new Date(best))) best = t;
  return best;
}

/** For sitemap.ts: only pages that are live and clear MIN_INDEXABLE. */
export async function allIndexablePaths(now = new Date()): Promise<SitemapPath[]> {
  const cities = (await repo.cities.list()).filter((c) => c.active);
  const cats = await repo.categories.list();
  const lm = await repo.content.lastModified();
  const cardTime = (e: { card: ListingCard }) => (e.card.kind === "venue" ? lm.venues : lm.listings).get(e.card.id);
  const out: SitemapPath[] = [];
  for (const c of cities) {
    const { counts, entries } = await cityPageCounts(c, now);
    const ok = (path: string) => (counts.get(path) ?? 0) >= MIN_INDEXABLE;
    // A hub page changes when any of the cards on it does.
    const hubTime = (pred: (e: (typeof entries)[number]) => boolean) => latest(entries.filter(pred).map(cardTime));
    // The city home is the hub: always listed while the city is live.
    out.push({ path: `/${c.slug}`, priority: 1, lastModified: hubTime(() => true) });
    for (const cat of cats.filter((x) => x.parentId === null && !x.hidden)) {
      const catPath = `/${c.slug}/${cat.slug}`;
      if (ok(catPath)) out.push({ path: catPath, priority: 0.8, lastModified: hubTime((e) => e.card.categorySlug === cat.slug) });
      for (const sub of cats.filter((x) => x.parentId === cat.id && !x.hidden)) {
        const subPath = `${catPath}/${sub.slug}`;
        if (ok(subPath)) out.push({ path: subPath, priority: 0.6, lastModified: hubTime((e) => e.card.categorySlug === cat.slug && e.subSlugs.includes(sub.slug)) });
      }
    }
    // Only listings that are actually shown (approved host, upcoming dates).
    for (const e of entries) out.push({ path: e.card.href, priority: 0.7, lastModified: cardTime(e) });
  }
  for (const h of await repo.hosts.list()) if (h.status === "approved" && !isStandalone(h)) out.push({ path: `/b/${h.slug}`, priority: 0.5, lastModified: lm.hosts.get(h.id) });
  return out;
}

/** Resolve saved ids (listings or venues, any city) into cards. */
export async function getSavedCards(ids: string[], now = new Date()) {
  if (!ids.length) return [];
  const out: ListingCard[] = [];
  for (const city of await repo.cities.list()) {
    const { entries } = await allCards(city, now);
    for (const e of entries) if (ids.includes(e.card.id)) out.push(e.card);
  }
  return ids.map((id) => out.find((c) => c.id === id)).filter((c): c is ListingCard => !!c);
}
