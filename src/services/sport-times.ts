import "server-only";
import type { Resource, SlotRule, Venue } from "@/contracts";
import { repo } from "@/repositories";
import { earlier, firstFreeByBand, type FreeStart } from "@/lib/slots/bands";
import { generateSlots } from "@/lib/slots/engine";
import { PLAY_BANDS, type PlayBandId } from "@/lib/sports/themes";
import { addDays, todayIST } from "@/lib/time";

export type FreeByBand = Partial<Record<PlayBandId, FreeStart>>;

/**
 * For each venue, the first start in each play band where one of its courts (of `sport`, if given) is free:
 * today if there's still one today, otherwise tomorrow. Uses real bookings, holds and blocks.
 */
export async function freeStartsByVenue(venues: { v: Venue; courts: Resource[]; rules: SlotRule[] }[], sport: string | undefined, now = new Date()) {
  const courts = venues.flatMap((x) => x.courts.filter((c) => !sport || c.sport === sport));
  const ruleOf = new Map(venues.flatMap((x) => x.rules).map((r) => [r.resourceId, r]));
  const ids = courts.map((c) => c.id);
  const today = todayIST(now);
  const days = [today, addDays(today, 1)];
  const [blocks, ...taken] = await Promise.all([ids.length ? repo.venues.blocks(ids) : [], ...days.map((d) => (ids.length ? repo.venues.taken(ids, d) : []))]);

  const out = new Map<string, FreeByBand>();
  for (const court of courts) {
    const rule = ruleOf.get(court.id);
    if (!rule) continue;
    const mine = out.get(court.venueId) ?? {};
    days.forEach((date, i) => {
      // Tomorrow only fills bands that have nothing left today.
      const slots = generateSlots({ resourceId: court.id, slotLengthMins: court.slotLengthMins, rule, date, taken: taken[i], blocks, now });
      const found = firstFreeByBand(slots, Math.max(rule.minMins, court.slotLengthMins), date);
      for (const b of PLAY_BANDS) {
        const cur = mine[b.id];
        if (i > 0 && cur && cur.date === today) continue;
        mine[b.id] = earlier(cur, found[b.id]);
      }
    });
    out.set(court.venueId, mine);
  }
  return out;
}
