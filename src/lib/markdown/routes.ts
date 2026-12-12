/**
 * Markdown twins: which public URLs have a markdown version.
 *
 * This file is pure (no database, no `server-only`) because the proxy imports it to decide, per request,
 * whether to rewrite to the markdown handler or let the HTML page render. The renderers that turn each
 * route into markdown live in `./renderers.ts`, keyed by the same ids; TypeScript makes you add one there
 * whenever you add a route here.
 *
 * Order matters: the first pattern that matches wins, so literal segments (`/:city/e/:slug`) come before
 * the catch-alls (`/:city/:category/:sub`).
 */

export const MARKDOWN_ROUTES = [
  { id: "root", pattern: "/" },
  { id: "for-hosts", pattern: "/for-hosts" },
  { id: "for-hosts-features", pattern: "/for-hosts/features" },
  // Brands (hosts). `/h/<slug>` isn't listed: that page permanently redirects to `/b/<slug>`.
  { id: "brand", pattern: "/b/:brand" },
  { id: "brand-city", pattern: "/b/:brand/:city" },
  { id: "event", pattern: "/:city/e/:slug" },
  { id: "venue", pattern: "/:city/v/:slug" },
  { id: "place", pattern: "/:city/p/:slug" },
  { id: "places", pattern: "/:city/places" },
  { id: "place-type", pattern: "/:city/places/:type" },
  { id: "city", pattern: "/:city" },
  { id: "category", pattern: "/:city/:category" },
  { id: "subcategory", pattern: "/:city/:category/:sub" },
] as const satisfies readonly { id: string; pattern: string }[];

export type MarkdownRouteId = (typeof MARKDOWN_ROUTES)[number]["id"];
export type MarkdownParams = Record<string, string>;

/**
 * Values a param may never take, because a real (non-public or non-listing) route lives there.
 * `:city` can't be any top-level app folder or metadata file; `:category` can't be a city sub-route.
 */
const RESERVED: Record<string, ReadonlySet<string>> = {
  city: new Set([
    "admin", "api", "b", "book", "city", "claim", "for-hosts", "h", "host", "legal", "login", "me", "media", "onboarding",
    "icon", "apple-icon", "opengraph-image", "twitter-image", "sitemap", "robots", "manifest", "llms", "index", "_next",
  ]),
  category: new Set(["e", "v", "p", "places", "search"]),
};

const SEGMENT = /^[a-z0-9][a-z0-9-]*$/i;

function matchPattern(pattern: string, pathname: string): MarkdownParams | null {
  const want = pattern.split("/").filter(Boolean);
  const got = pathname.split("/").filter(Boolean);
  if (want.length !== got.length) return null;
  const params: MarkdownParams = {};
  for (let i = 0; i < want.length; i++) {
    const w = want[i];
    const g = got[i];
    if (w.startsWith(":")) {
      const name = w.slice(1);
      if (!SEGMENT.test(g) || RESERVED[name]?.has(g.toLowerCase())) return null;
      params[name] = g;
    } else if (w !== g) return null;
  }
  return params;
}

/** The markdown route for a page path (no `.md` suffix, no trailing slash), or null to fall through to HTML. */
export function matchMarkdownRoute(pathname: string): { id: MarkdownRouteId; params: MarkdownParams } | null {
  for (const r of MARKDOWN_ROUTES) {
    const params = matchPattern(r.pattern, pathname);
    if (params) return { id: r.id, params };
  }
  return null;
}

/**
 * Split a request path into the page path and whether it carried the `.md` suffix.
 * `/nagpur/e/x.md` → `/nagpur/e/x`; `/index.md` → `/`; trailing slashes are dropped.
 */
export function pagePath(pathname: string): { path: string; suffix: boolean } {
  let p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const suffix = p.endsWith(".md");
  if (suffix) p = p.slice(0, -3);
  if (p === "/index" || p === "") p = "/";
  return { path: p, suffix };
}

/** The explicit markdown URL for a page path: `/nagpur` → `/nagpur.md`, `/` → `/index.md`. */
export function markdownHref(path: string) {
  return path === "/" ? "/index.md" : `${path}.md`;
}

/**
 * Whether an Accept header prefers markdown over HTML: the highest q wins, ties go to whichever is listed
 * first. Wildcards (`*\/*`, `text/*`) never select markdown on their own, so browsers always get HTML.
 */
export function prefersMarkdown(accept: string | null | undefined): boolean {
  if (!accept) return false;
  let md: { q: number; i: number } | null = null;
  let html: { q: number; i: number } | null = null;
  accept.split(",").forEach((part, i) => {
    const [type, ...rest] = part.trim().toLowerCase().split(";");
    const qParam = rest.map((s) => s.trim()).find((s) => s.startsWith("q="));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    if (!Number.isFinite(q)) return;
    const t = type.trim();
    if ((t === "text/markdown" || t === "text/x-markdown") && (!md || q > md.q)) md = { q, i };
    if ((t === "text/html" || t === "application/xhtml+xml") && (!html || q > html.q)) html = { q, i };
  });
  const m = md as { q: number; i: number } | null;
  const h = html as { q: number; i: number } | null;
  if (!m || m.q <= 0) return false;
  if (!h) return true;
  return m.q > h.q || (m.q === h.q && m.i < h.i);
}

/** Where the proxy rewrites markdown requests (an internal route handler; robots.txt disallows /api/). */
export const MARKDOWN_HANDLER_PREFIX = "/api/markdown";
