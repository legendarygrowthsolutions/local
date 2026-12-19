/**
 * Events we show from another platform (the event sync's `l_imp1_…` listings, and the dev crawl's `l_ngp_…`) carry
 * that platform's terms in "Things to know". Refunds and changes follow those terms only, never a tonite booking
 * type's policy: checkout quotes them, and guests can't cancel or move such a booking themselves.
 */
const PREFIXES = ["l_imp1_", "l_ngp_"];

export const isFromElsewhere = (listing: { id: string } | null | undefined) => !!listing && PREFIXES.some((p) => listing.id.startsWith(p));

/** "No, tickets for this event are non-refundable." → "Tickets for this event are non-refundable." */
function tidy(line: string) {
  const s = line.trim().replace(/^(yes|no)\s*[,.:-]\s*/i, "");
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** The source's own lines about refunds and cancellations, as written there. */
export function sourceRefundLines(thingsToKnow: readonly string[]): string[] {
  return thingsToKnow.filter((l) => /refund|cancel/i.test(l)).map(tidy).filter(Boolean);
}

/** One line for checkout and the booking page. */
export function sourcePolicy(thingsToKnow: readonly string[]): string {
  const lines = sourceRefundLines(thingsToKnow);
  return lines.length ? lines.join(" ") : "Cancellations and refunds follow the organiser's terms for this event.";
}

/** The event sync writes "Venue to be announced" when the source hasn't named the venue yet. */
export const venueTba = (venue: string | null | undefined) => !venue || /to be announced|\bTBA\b|\bTBD\b/i.test(venue);
