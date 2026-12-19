/**
 * `SITE_MODE=coming-soon` (runtime env) turns the site into a pre-launch site: a landing page at `/`,
 * the policies under /legal and the contact page. Every other public page redirects to `/` (see src/proxy.ts),
 * and the page chrome needs no database rows. Used on tonite.in until launch.
 *
 * The work areas stay reachable (`/host`, `/admin`, `/ops` and their sign-in), so organisers and the tonite team can
 * set up before launch; they still need a sign-in, and nobody can sign in until OTP_PROVIDER is set.
 *
 * Soft launch: `SITE_OPEN_EVENTS` lists event slugs (comma-separated, e.g. `decfy-2026`) that are on sale before the
 * rest of the site. Their event pages open, with what buying a ticket needs: guest sign-in, the booking and payment
 * pages, and the guest's bookings. Holds for anything else are refused (services/bookings.ts `holdBooking`).
 * API routes are not gated here: keep them inert with the env (no OTP_PROVIDER, PAYMENT_PROVIDER=none) until then.
 */
export const comingSoon = () => process.env.SITE_MODE === "coming-soon";

/** Event slugs on sale while the site is coming soon. */
export function openEvents(): string[] {
  return (process.env.SITE_OPEN_EVENTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Whether this event (by slug) can be booked now: always once launched; before launch only the ones listed. */
export const eventOnSale = (slug: string) => !comingSoon() || openEvents().includes(slug.toLowerCase());

const WORK = /^\/(?:host|admin|ops)(?:[/?#]|$)/;
/** What buying one of the open events needs, beyond its own page. */
const BUYING = /^\/(?:login|onboarding|book\/(?:e|pay|done)\/[^/]+|me(?:\/bookings(?:\/[^/]+)?)?)\/?$/;

/** What a coming-soon site still serves. Everything else goes to `/`. */
export function openWhileComingSoon(pathname: string) {
  if (pathname === "/" || pathname === "/contact" || pathname === "/legal" || pathname.startsWith("/legal/")) return true;
  if (WORK.test(pathname)) return true;
  const open = openEvents();
  if (!open.length) return false;
  if (BUYING.test(pathname)) return true;
  // /<city>/e/<slug>, and what hangs off it (its share image, its card balance page).
  const m = /^\/[^/]+\/e\/([^/]+)(?:\/.*)?$/.exec(pathname);
  return !!m && open.includes(decodeURIComponent(m[1]).toLowerCase());
}
