/**
 * Site design: "classic" (the current look) or "v2" (flat, bold, sticker-style).
 *
 * While v2 is in preview, every page can be seen in it by putting /v2 in front of its address
 * (/v2/nagpur/events). src/proxy.ts strips the prefix, serves the normal page and tells it which
 * design to draw with the DESIGN_HEADER request header. A visit to /v2 also sets DESIGN_COOKIE, so
 * links (which point at normal addresses) are redirected back under /v2 and the visitor stays in it.
 * `?design=classic` on any address leaves the preview.
 *
 * To make v2 the site's design: set DEFAULT_DESIGN to "v2". The proxy then redirects /v2/... to the
 * plain address and every page renders in v2. The classic code paths can then be deleted.
 */
export type Design = "classic" | "v2";

export const DEFAULT_DESIGN: Design = "classic";

export const DESIGN_PREFIX = "/v2";
export const DESIGN_HEADER = "x-tonite-design";
export const DESIGN_COOKIE = "tonite_design";

/** "/v2/nagpur/events" → "/nagpur/events"; null when the path isn't under the prefix. */
export function stripDesignPrefix(path: string): string | null {
  if (path === DESIGN_PREFIX) return "/";
  if (path.startsWith(`${DESIGN_PREFIX}/`)) return path.slice(DESIGN_PREFIX.length);
  return null;
}

export function isDesign(value: string | null | undefined): value is Design {
  return value === "classic" || value === "v2";
}
