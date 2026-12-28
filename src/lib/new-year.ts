import type { ListingCard } from "@/contracts";
import { formatINR } from "@/lib/pricing";
import { daysBetween, formatDateLong, formatMins, fromISO, todayIST } from "@/lib/time";
import { venueTba } from "@/lib/source-terms";
import { SITE_NAME } from "@/lib/utils";

export interface Faq {
  q: string;
  a: string;
}

/** "3 days to go", "Tomorrow night", "Tonight"; after midnight "Happy New Year". Null until the last month. */
export function newYearCountdown(eve: string, now = new Date()): string | null {
  const days = daysBetween(todayIST(now), eve);
  if (days > 31) return null;
  return days < 0 ? "Happy New Year" : days === 0 ? "Tonight" : days === 1 ? "Tomorrow night" : `${days} days to go`;
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * Questions on the New Year page. Every answer is worked out from the listed events, so it can't say
 * anything the events don't; a question the listings can't answer is left out.
 */
export function newYearFaq(cityName: string, eve: string, items: ListingCard[]): Faq[] {
  if (!items.length) return [];
  const out: Faq[] = [];
  const n = items.length;
  const day = formatDateLong(eve);

  const named = items.slice(0, 5).map((c) => (c.venueName && !venueTba(c.venueName) && !c.title.includes(c.venueName) ? `${c.title} (${c.venueName})` : c.title));
  out.push({
    q: `Which New Year parties are happening in ${cityName} on 31 December ${eve.slice(0, 4)}?`,
    a: `${SITE_NAME} lists ${n} ${n === 1 ? "event" : "events"} in ${cityName} on ${day}${n > named.length ? `, including ${list(named)}` : `: ${list(named)}`}.`,
  });

  const priced = items.filter((c) => c.priceFrom !== null && c.priceFrom > 0).sort((a, b) => a.priceFrom! - b.priceFrom!);
  if (priced.length > 1) {
    const [low, high] = [priced[0], priced[priced.length - 1]];
    out.push({
      q: `How much do New Year party tickets cost in ${cityName}?`,
      a:
        low.priceFrom === high.priceFrom
          ? `Listed tickets start at ${formatINR(low.priceFrom!)}.`
          : `The lowest starting price is ${formatINR(low.priceFrom!)}, for ${low.title}. Starting prices go up to ${formatINR(high.priceFrom!)}, for ${high.title}. Prices can change as tickets sell.`,
    });
  }

  // A repeating event's card shows its next date, which may not be the 31st: only count the night itself.
  const starts = items.flatMap((c) => (c.startsAt && fromISO(c.startsAt).ymd === eve ? [fromISO(c.startsAt).mins] : []));
  if (starts.length > 1) {
    const [a, b] = [Math.min(...starts), Math.max(...starts)].map((m) => formatMins(m, { compact: true }));
    out.push({
      q: `What time do New Year's Eve parties start in ${cityName}?`,
      a: `${a === b ? `The listed events start at ${a}.` : `Listed start times run from ${a} to ${b}.`} Each event's page has its full timings.`,
    });
  }

  const areas = new Map<string, number>();
  for (const c of items) if (c.areaName && c.areaName !== cityName) areas.set(c.areaName, (areas.get(c.areaName) ?? 0) + 1);
  const top = [...areas].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  if (top.length > 1) {
    out.push({
      q: `Which areas of ${cityName} have New Year parties?`,
      a: `By number of events: ${list(top.map(([name, k]) => `${name} (${k})`))}.`,
    });
  }

  out.push({
    q: "How do I book?",
    a: `Open an event on this page and use the button there. Some tickets are booked on ${SITE_NAME}; for others the button takes you to the site selling them.`,
  });
  return out;
}
