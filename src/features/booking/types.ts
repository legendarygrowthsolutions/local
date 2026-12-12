import type { ListingDetail, VenueDetail } from "@/contracts";

/**
 * `festivalSessions`: for a multi-day event, EVERY day of it (the detail's `sessions` leaves out days
 * that have ended), so the picker can show a past day as ended and prices exactly as the server does.
 */
export type JourneyTarget = { kind: "e"; detail: ListingDetail; festivalSessions?: ListingDetail["sessions"] } | { kind: "v"; detail: VenueDetail };

export const draftKey = (t: JourneyTarget) => `${t.kind}:${t.kind === "e" ? t.detail.listing.id : t.detail.venue.id}`;
