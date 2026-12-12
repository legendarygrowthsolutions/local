import { z } from "zod";

/**
 * Open games. A group is a city and a sport; a session is one game a player posted at a venue in
 * that group, with spots others can take. See 0021_play_sessions.
 */

export const PLAY_LIMITS = { maxSpots: 30, minMins: 30, maxMins: 240, maxDaysAhead: 30, noteMax: 140 } as const;

export const PlaySessionSchema = z.object({
  id: z.string(),
  cityId: z.string(),
  sport: z.string(),
  venueId: z.string(),
  hostUserId: z.string(),
  /** UTC ISO strings. */
  startsAt: z.string(),
  endsAt: z.string(),
  /** Players the host wants, not counting themself. */
  spots: z.number().int(),
  /** Players who took a spot (the host is not counted). */
  joined: z.number().int(),
  /** The court's price for the game at the venue's rates when it was posted, in rupees. Null when the venue lists no rates. */
  totalCost: z.number().nullable(),
  note: z.string().nullable(),
  status: z.enum(["open", "cancelled"]),
  createdAt: z.string(),
});
export type PlaySession = z.infer<typeof PlaySessionSchema>;

export const CreatePlaySessionSchema = z.object({
  city: z.string().min(1).max(60),
  sport: z.string().min(1).max(60),
  venueId: z.string().min(1).max(60),
  startsAt: z.iso.datetime({ offset: true }),
  durationMins: z.number().int().min(PLAY_LIMITS.minMins).max(PLAY_LIMITS.maxMins),
  spots: z.number().int().min(1).max(PLAY_LIMITS.maxSpots),
  note: z.string().trim().max(PLAY_LIMITS.noteMax).nullable().optional(),
});
export type CreatePlaySession = z.infer<typeof CreatePlaySessionSchema>;

/** One person in a game as another person may see them. `phone` is present only for people in the same game. */
export interface PlayPlayerView {
  name: string;
  avatar: string | null;
  host: boolean;
  you: boolean;
  phone?: string;
}

export interface PlayVenueView {
  id: string;
  name: string;
  slug: string;
  area: string;
  address: string;
  lat: number;
  lng: number;
  href: string;
  /** Rates of the venue's cheapest court for this sport; null when it lists none. */
  rate: { priceBase: number; pricePeak: number; peak: { days: number[]; fromMins: number; toMins: number }[] } | null;
}

export interface PlaySessionView {
  id: string;
  sport: string;
  venue: PlayVenueView;
  startsAt: string;
  endsAt: string;
  spots: number;
  joined: number;
  spotsLeft: number;
  totalCost: number | null;
  /** The court's hourly rate over this game (peak hours included). Null without rates. */
  perHour: number | null;
  /** Each person's share with the people in the game now, and if every spot fills. Null without rates. */
  split: { now: number; ifFull: number } | null;
  note: string | null;
  status: PlaySession["status"];
  /** The viewer's part in this game. */
  role: "host" | "player" | null;
  /** Host first, then players in joining order. */
  players: PlayPlayerView[];
}

export interface PlayGroupView {
  city: { slug: string; name: string };
  sport: { slug: string; name: string };
  venues: PlayVenueView[];
  sessions: PlaySessionView[];
}

/** An equal share of the bill, rounded up to the rupee so the shares always cover it. */
export function splitBill(total: number, people: number) {
  return Math.ceil(total / Math.max(1, people));
}

/** First name only: what people outside a game see. */
export function publicName(name: string | null | undefined) {
  return (name ?? "").trim().split(/\s+/)[0] || "Player";
}
