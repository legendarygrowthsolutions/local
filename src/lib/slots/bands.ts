import type { Slot } from "@/contracts";
import { PLAY_BANDS, type PlayBandId } from "@/lib/sports/themes";

export interface FreeStart {
  /** IST date (YYYY-MM-DD) and minutes from midnight of the first free start. */
  date: string;
  startMins: number;
  startsAt: string;
}

/**
 * The earliest start in each play band where a court is free for at least `minMins` in a row
 * (a court with 30-minute slots and a 60-minute minimum needs two free slots back to back).
 * Only `available` slots count: past, booked, held and blocked ones don't.
 */
export function firstFreeByBand(slots: Slot[], minMins: number, date: string): Partial<Record<PlayBandId, FreeStart>> {
  const out: Partial<Record<PlayBandId, FreeStart>> = {};
  const sorted = [...slots].sort((a, b) => a.startMins - b.startMins);
  for (let i = 0; i < sorted.length; i++) {
    const first = sorted[i];
    if (first.status !== "available") continue;
    // Extend a run of back-to-back free slots until it covers the minimum.
    let end = first.endMins;
    for (let j = i + 1; end - first.startMins < minMins && j < sorted.length; j++) {
      const s = sorted[j];
      if (s.status !== "available" || s.startMins > end) break;
      end = s.endMins;
    }
    if (end - first.startMins < minMins) continue;
    const band = PLAY_BANDS.find((b) => first.startMins >= b.from && first.startMins < b.to);
    if (band && !out[band.id]) out[band.id] = { date, startMins: first.startMins, startsAt: first.startsAt };
  }
  return out;
}

/** Earlier of two starts (by date, then time). */
export function earlier(a: FreeStart | undefined, b: FreeStart | undefined) {
  if (!a) return b;
  if (!b) return a;
  return a.date !== b.date ? (a.date < b.date ? a : b) : a.startMins <= b.startMins ? a : b;
}
