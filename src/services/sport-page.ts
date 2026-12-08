import "server-only";
import type { City } from "@/contracts";
import { formatMins, todayIST } from "@/lib/time";
import { PLAY_BANDS, rentsGear, type PlayBandId, type SportStats } from "@/lib/sports/themes";
import { allCards } from "./discover";
import { freeStartsByVenue } from "./sport-times";

export interface PlayBandSummary {
  id: PlayBandId;
  label: string;
  hint: string;
  /** Venues with a court free in this band (today, or tomorrow once today's band has passed). */
  venues: number;
  /** The soonest one, for the shortcut's second line. */
  first: { venue: string; href: string; when: string } | null;
}

export interface SportPageData {
  stats: SportStats;
  bands: PlayBandSummary[];
  /** Venues where you can rent gear, for the beginner card. */
  gearVenues: number;
}

/** Live numbers for a sports page (all sports, or one when `sport` is given). */
export async function getSportPage(city: City, sport: string | undefined, now = new Date()): Promise<SportPageData> {
  const { entries } = await allCards(city, now);
  const venues = entries.filter((e) => e.venue && (!sport || e.subSlugs.includes(sport)));
  const courts = venues.flatMap((e) => e.venue!.courts.filter((c) => !sport || c.sport === sport));
  const ids = new Set(courts.map((c) => c.id));
  const stats: SportStats = {
    venues: venues.length,
    courts: courts.length,
    covered: courts.filter((c) => c.indoor).length,
    lateVenues: venues.filter((e) => e.venue!.rules.some((r) => ids.has(r.resourceId) && r.closeMins >= 1440)).length,
    city: city.name,
  };

  const free = await freeStartsByVenue(venues.map((e) => e.venue!), sport, now);
  const today = todayIST(now);
  const bands = PLAY_BANDS.map((b) => {
    const hits = venues
      .map((e) => ({ e, f: free.get(e.card.id)?.[b.id] }))
      .filter((x) => x.f)
      // Soonest first; ties go to the more featured venue, then by name, so the pick is stable.
      .sort((x, y) => Date.parse(x.f!.startsAt) - Date.parse(y.f!.startsAt) || (x.e.featuredRank ?? 99) - (y.e.featuredRank ?? 99) || x.e.card.title.localeCompare(y.e.card.title));
    const top = hits[0];
    return {
      id: b.id,
      label: b.label,
      hint: b.hint,
      venues: hits.length,
      first: top ? { venue: top.e.card.title, href: top.e.card.href, when: `${top.f!.date === today ? "Today" : "Tomorrow"} ${formatMins(top.f!.startMins, { compact: true })}` } : null,
    };
  });

  return { stats, bands, gearVenues: venues.filter((e) => rentsGear(e.venue!.v)).length };
}
