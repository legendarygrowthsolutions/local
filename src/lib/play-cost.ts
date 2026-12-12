import type { SlotRule } from "@/contracts";
import { slotPrice } from "./slots/engine";
import { fromISO } from "./time";

/** The part of a court's price rule a game's cost depends on: hourly rates and when the peak one applies. */
export type PlayRate = Pick<SlotRule, "priceBase" | "pricePeak" | "peak">;

/**
 * What a court costs for a game, from the venue's own rates: each half hour is charged at the peak
 * or the usual hourly rate, the way a booking is. `perHour` is the average over the game.
 */
export function courtCost(rate: PlayRate, startsAt: string, durationMins: number): { total: number; perHour: number } {
  const { ymd, mins } = fromISO(startsAt);
  let total = 0;
  for (let t = 0; t < durationMins; t += 30) total += slotPrice(rate as SlotRule, ymd, mins + t, Math.min(30, durationMins - t));
  return { total, perHour: Math.round((total * 60) / durationMins) };
}
