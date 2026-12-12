import "server-only";
import {
  PLAY_LIMITS, publicName, splitBill,
  type City, type CreatePlaySession, type PlayGroupView, type PlayPlayerView, type PlaySession, type PlaySessionView, type PlayVenueView, type Venue,
} from "@/contracts";
import { newId } from "@/lib/crypto";
import { courtCost } from "@/lib/play-cost";
import { repo } from "@/repositories";
import { getCity, resolveCategory } from "./catalog";
import { badRequest, conflict, forbidden, notFound } from "./errors";
import { rateLimit } from "./rate-limit";

/**
 * Open games. A group is a city and a sport: every live venue there that offers the sport, and the
 * games players have posted at them. Anyone can read a group; names are first names only and phone
 * numbers go only to people in the same game (the host and whoever joined).
 */

const MAX_HOSTING = 5;
const HOUR = 3_600_000;

async function group(citySlug: string, sportSlug: string) {
  const city = await getCity(citySlug);
  const sport = (await resolveCategory("sports", sportSlug))?.sub;
  return city && sport ? { city, sport } : null;
}

async function venueViews(city: City, venues: Venue[], sport: string): Promise<Map<string, PlayVenueView>> {
  const areas = new Map((await repo.areas.listByCity(city.id)).map((a) => [a.id, a.name]));
  // The rate a game is costed at: the venue's cheapest court for this sport.
  const courts = (await repo.venues.resources(venues.map((v) => v.id))).filter((r) => r.sport === sport);
  const venueOf = new Map(courts.map((r) => [r.id, r.venueId]));
  const rates = new Map<string, NonNullable<PlayVenueView["rate"]>>();
  for (const r of await repo.venues.slotRules(courts.map((c) => c.id))) {
    const venueId = venueOf.get(r.resourceId)!;
    if (!r.priceBase || (rates.get(venueId)?.priceBase ?? Infinity) <= r.priceBase) continue;
    rates.set(venueId, { priceBase: r.priceBase, pricePeak: r.pricePeak || r.priceBase, peak: r.peak });
  }
  return new Map(
    venues.map((v) => [
      v.id,
      { id: v.id, name: v.name, slug: v.slug, area: areas.get(v.areaId) ?? city.name, address: v.address, lat: v.lat, lng: v.lng, href: `/${city.slug}/v/${v.slug}`, rate: rates.get(v.id) ?? null },
    ]),
  );
}

async function views(sessions: PlaySession[], venues: Map<string, PlayVenueView>, viewerId: string | null): Promise<PlaySessionView[]> {
  const rows = await repo.play.players(sessions.map((s) => s.id));
  const people = new Map((await repo.play.people([...new Set([...sessions.map((s) => s.hostUserId), ...rows.map((r) => r.userId)])])).map((p) => [p.id, p]));
  const out: PlaySessionView[] = [];
  for (const s of sessions) {
    const venue = venues.get(s.venueId);
    if (!venue) continue; // the venue went offline after the game was posted
    const ids = [s.hostUserId, ...rows.filter((r) => r.sessionId === s.id).map((r) => r.userId)];
    const role = viewerId === s.hostUserId ? "host" : viewerId && ids.includes(viewerId) ? "player" : null;
    const players: PlayPlayerView[] = ids.map((id, i) => {
      const p = people.get(id);
      // Numbers are shared inside a game only: the viewer has to be in it to get anyone's.
      return { name: publicName(p?.name), avatar: p?.avatar ?? null, host: i === 0, you: id === viewerId, ...(role && p ? { phone: p.phone } : {}) };
    });
    out.push({
      id: s.id,
      sport: s.sport,
      venue,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      spots: s.spots,
      joined: s.joined,
      spotsLeft: Math.max(0, s.spots - s.joined),
      totalCost: s.totalCost,
      perHour: s.totalCost ? Math.round((s.totalCost * 3_600_000) / (Date.parse(s.endsAt) - Date.parse(s.startsAt))) : null,
      split: s.totalCost ? { now: splitBill(s.totalCost, s.joined + 1), ifFull: splitBill(s.totalCost, s.spots + 1) } : null,
      note: s.note,
      status: s.status,
      role,
      players,
    });
  }
  return out;
}

const venuesFor = async (city: City, sport: string) => (await repo.venues.listLive(city.id)).filter((v) => v.sports.includes(sport)).sort((a, b) => a.name.localeCompare(b.name));

/** A city's group for one sport: its venues and the games that haven't ended, soonest first. Null for an unknown city or sport. */
export async function getPlayGroup(citySlug: string, sportSlug: string, viewerId: string | null, now = new Date()): Promise<PlayGroupView | null> {
  const g = await group(citySlug, sportSlug);
  if (!g) return null;
  const venues = await venueViews(g.city, await venuesFor(g.city, g.sport.slug), g.sport.slug);
  const sessions = await views(await repo.play.listUpcoming(g.city.id, g.sport.slug, now.toISOString()), venues, viewerId);
  return { city: { slug: g.city.slug, name: g.city.name }, sport: { slug: g.sport.slug, name: g.sport.name }, venues: [...venues.values()], sessions };
}

/** Games at one venue that still need players, soonest first (for the venue's own page). Names only, never numbers. */
export async function getVenueOpenGames(city: City, venue: Venue, now = new Date()): Promise<PlaySessionView[]> {
  const sessions = (await repo.play.listUpcomingByVenue(venue.id, now.toISOString())).filter((s) => s.joined < s.spots && s.startsAt > now.toISOString());
  if (!sessions.length) return [];
  const out: PlaySessionView[] = [];
  // Rates differ by sport, so cost each sport's games against its own courts.
  for (const sport of new Set(sessions.map((s) => s.sport))) out.push(...(await views(sessions.filter((s) => s.sport === sport), await venueViews(city, [venue], sport), null)));
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export interface PlayGroupSummary {
  slug: string;
  name: string;
  venues: number;
  games: number;
}

/** Every sport with a venue in this city, with how many games are open. Busiest first. */
export async function listPlayGroups(city: City, now = new Date()): Promise<PlayGroupSummary[]> {
  const [cats, venues, games] = await Promise.all([repo.categories.list(), repo.venues.listLive(city.id), repo.play.countUpcomingByCity(city.id, now.toISOString())]);
  const sports = cats.find((c) => c.parentId === null && c.slug === "sports");
  return cats
    .filter((c) => c.parentId === sports?.id && !c.hidden)
    .map((c) => ({ slug: c.slug, name: c.name, venues: venues.filter((v) => v.sports.includes(c.slug)).length, games: games.get(c.slug) ?? 0 }))
    .filter((g) => g.venues > 0)
    .sort((a, b) => b.games - a.games || b.venues - a.venues || a.name.localeCompare(b.name));
}

async function one(id: string, viewerId: string): Promise<PlaySessionView> {
  const s = await repo.play.byId(id);
  const city = s && (await repo.cities.byId(s.cityId));
  const venue = s && (await repo.venues.byId(s.venueId));
  if (!s || !city || !venue) throw notFound("That game is no longer listed");
  const [view] = await views([s], await venueViews(city, [venue], s.sport), viewerId);
  return view;
}

export async function createPlaySession(userId: string, input: CreatePlaySession, now = new Date()): Promise<PlaySessionView> {
  const g = await group(input.city, input.sport);
  if (!g) throw notFound("We don't have that sport in this city yet");
  const venue = await repo.venues.byId(input.venueId);
  if (!venue || venue.status !== "live" || venue.cityId !== g.city.id || !venue.sports.includes(g.sport.slug)) throw badRequest(`Pick a ${g.sport.name.toLowerCase()} venue in ${g.city.name}`, "bad_venue");
  const start = new Date(input.startsAt);
  if (start.getTime() <= now.getTime()) throw badRequest("Pick a time that hasn't passed", "past");
  if (start.getTime() > now.getTime() + PLAY_LIMITS.maxDaysAhead * 24 * HOUR) throw badRequest(`Games can be posted up to ${PLAY_LIMITS.maxDaysAhead} days ahead`, "too_far");
  await rateLimit(`play:create:${userId}`, 10, HOUR, "You've posted a lot of games. Try again in a while.", now);
  if ((await repo.play.countUpcomingByHost(userId, now.toISOString())) >= MAX_HOSTING) throw conflict(`You're already hosting ${MAX_HOSTING} games. Cancel one to post another.`, "too_many");
  const rate = (await venueViews(g.city, [venue], g.sport.slug)).get(venue.id)!.rate;
  const s = await repo.play.insert({
    id: newId("ps"),
    cityId: g.city.id,
    sport: g.sport.slug,
    venueId: venue.id,
    hostUserId: userId,
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + input.durationMins * 60_000).toISOString(),
    spots: input.spots,
    joined: 0,
    totalCost: rate ? courtCost(rate, start.toISOString(), input.durationMins).total : null,
    note: input.note || null,
    status: "open",
    createdAt: now.toISOString(),
  });
  return one(s.id, userId);
}

async function live(id: string, now: Date) {
  const s = await repo.play.byId(id);
  if (!s) throw notFound("That game is no longer listed");
  if (s.status !== "open") throw conflict("The host cancelled this game", "cancelled");
  if (s.endsAt <= now.toISOString()) throw conflict("This game is over", "ended");
  return s;
}

/** Take a spot. From here the player and everyone else in the game can see each other's numbers. */
export async function joinPlaySession(userId: string, id: string, now = new Date()): Promise<PlaySessionView> {
  const s = await live(id, now);
  if (s.hostUserId === userId) throw conflict("You're hosting this game", "host");
  await rateLimit(`play:join:${userId}`, 30, HOUR, "You've joined a lot of games. Try again in a while.", now);
  const res = await repo.play.join(id, userId, now.toISOString());
  if (res === "full") throw conflict("The last spot just went. Try another game.", "full");
  return one(id, userId);
}

export async function leavePlaySession(userId: string, id: string, now = new Date()): Promise<PlaySessionView> {
  await live(id, now);
  if (!(await repo.play.leave(id, userId))) throw conflict("You're not in this game", "not_joined");
  return one(id, userId);
}

export async function cancelPlaySession(userId: string, id: string, now = new Date()): Promise<{ ok: true }> {
  const s = await live(id, now);
  if (s.hostUserId !== userId) throw forbidden("Only the host can cancel a game");
  await repo.play.cancel(id);
  return { ok: true };
}
