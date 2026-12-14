/**
 * `SITE_MODE=coming-soon` (runtime env) turns the site into a pre-launch site: a landing page at `/`,
 * the policies under /legal and the contact page. Every other page redirects to `/` (see src/proxy.ts),
 * and the page chrome needs no database rows. Used on tonite.in until launch.
 */
export const comingSoon = () => process.env.SITE_MODE === "coming-soon";

/** What a coming-soon site still serves. Everything else goes to `/`. */
export function openWhileComingSoon(pathname: string) {
  return pathname === "/" || pathname === "/contact" || pathname === "/legal" || pathname.startsWith("/legal/");
}
