import { haversineKm } from "./geo";

type Point = { lat: number; lng: number };

/**
 * Order open games for a player: nearest venue first when we know where they are, the soonest game
 * first among those equally far (the same venue) and whenever we don't. Each game comes back with
 * its distance (null without a position).
 */
export function rankGames<G extends { startsAt: string; venue: Point }>(games: G[], at: Point | null): { game: G; km: number | null }[] {
  return games
    .map((game) => ({ game, km: at ? haversineKm(at, game.venue) : null }))
    .sort((a, b) => (a.km ?? 0) - (b.km ?? 0) || a.game.startsAt.localeCompare(b.game.startsAt));
}

/** Venues nearest first, by name when equally far or when we don't know where the player is. */
export function rankVenues<V extends Point & { name: string }>(venues: V[], at: Point | null): (V & { km: number | null })[] {
  return venues.map((v) => ({ ...v, km: at ? haversineKm(at, v) : null })).sort((a, b) => (a.km ?? 0) - (b.km ?? 0) || a.name.localeCompare(b.name));
}
