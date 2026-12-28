/**
 * Listings that don't take bookings here ("Info only" templates) but carry an `externalUrl`: imported events whose
 * tickets are sold on another platform, or a host's own ticketing page. The call to action sends people there,
 * named after the platform when we know it.
 */
const PLATFORMS: Record<string, string> = {
  "in.bookmyshow.com": "BookMyShow",
  "bookmyshow.com": "BookMyShow",
  "www.district.in": "District",
  "district.in": "District",
  "ticketwings.in": "TicketWings",
  "sortmyscene.com": "SortMyScene",
  "www.sortmyscene.com": "SortMyScene",
  "www.nagpurevents.in": "NagpurEvents",
};

export interface ExternalBooking {
  href: string;
  /** Button label, e.g. "Book on BookMyShow". */
  label: string;
  /** Line under the price, e.g. "Tickets sold on BookMyShow". */
  note: string;
  platform: string | null;
}

export function externalBooking(url: string | null | undefined, free: boolean): ExternalBooking | null {
  if (!url) return null;
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    host = u.hostname.toLowerCase();
  } catch {
    return null;
  }
  const platform = PLATFORMS[host] ?? null;
  // An organiser's post: they take bookings by message, a form in their bio or at the door.
  if (host === "www.instagram.com" || host === "instagram.com") return { href: url, label: "See details on Instagram", note: `${free ? "Free entry · details" : "Booking details"} on the organiser's Instagram`, platform };
  if (platform === "NagpurEvents") return { href: url, label: "See event details", note: "Details on NagpurEvents", platform };
  if (platform)
    return free
      ? { href: url, label: `Reserve on ${platform}`, note: `Free entry · get your pass on ${platform}`, platform }
      : { href: url, label: `Book on ${platform}`, note: `Tickets sold on ${platform}`, platform };
  return free
    ? { href: url, label: "Reserve a spot", note: "Free entry · reserve on the organiser's site", platform }
    : { href: url, label: "Get tickets", note: "Tickets sold on the organiser's site", platform };
}
