/**
 * Where a court gets booked. For now every sports venue is booked on KheloMore: our venue pages send people
 * there and the site takes no court bookings from guests. The slot picker, the hold service and the host
 * console's walk-in bookings are untouched, so setting this to "here" turns booking on the site back on.
 */
export const SPORTS_BOOKING: "khelomore" | "here" = "khelomore";

export const sportsBookedElsewhere = () => SPORTS_BOOKING === "khelomore";

export const SPORTS_BOOKING_PARTNER = "KheloMore";

/** KheloMore's list of venues in a city: the fallback for a venue we hold no KheloMore page for. */
export const khelomoreCityUrl = (citySlug: string) => `https://www.khelomore.com/sports-venues/${citySlug}`;
