import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/session-cookie";
import { DEFAULT_DESIGN, DESIGN_COOKIE, DESIGN_HEADER, DESIGN_PREFIX, stripDesignPrefix } from "@/lib/design";
import {
  acceptsPage,
  isAiAgent,
  MARKDOWN_HANDLER_PREFIX,
  markdownHref,
  matchMarkdownRoute,
  NEGOTIATION_VARY,
  pagePath,
  prefersMarkdown,
} from "@/lib/markdown/routes";
import { comingSoon, openWhileComingSoon } from "@/lib/site-mode";

/**
 * Markdown twins (content negotiation on the same URL). For public page URLs listed in
 * src/lib/markdown/routes.ts:
 * - `Accept: text/markdown` (preferred over text/html), `?format=md`, a `.md` suffix, or a known AI
 *   crawler's User-Agent (unless `?format=html`) → rewrite to the markdown route handler (the URL the
 *   client sees doesn't change);
 * - an Accept header that allows neither HTML nor markdown → 406 Not Acceptable;
 * - otherwise the HTML page renders as usual, advertising the twin with `Link: <…>; rel="alternate"`.
 * Anything else passes straight through. This follows the Dualmark AEO spec v1.0 (dualmark.dev).
 */
/**
 * Staying signed in: a visit re-issues the sign-in cookie with a fresh 90 days, so the browser never
 * drops it on someone who keeps coming back. Only the expiry changes; whether the token is still
 * good is decided by the database as before (lib/session.ts).
 */
function keepSignedIn(req: NextRequest, res: NextResponse) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  // Real visits only: link prefetches would re-send the cookie dozens of times per page.
  if (token && req.method === "GET" && !req.headers.has("next-router-prefetch")) res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}

/**
 * Design preview (lib/design.ts). Returns a response to send now (a redirect), or how to serve the
 * request: the path the page lives at, and whether it renders in v2.
 */
function designFor(req: NextRequest): { redirect: NextResponse } | { pathname: string; v2: boolean } {
  const { pathname, search, searchParams } = req.nextUrl;
  const stripped = stripDesignPrefix(pathname);
  const isGet = req.method === "GET" || req.method === "HEAD";

  // v2 is the site's design: old /v2 links go to the plain address.
  if (DEFAULT_DESIGN === "v2") {
    if (stripped !== null && isGet) return { redirect: NextResponse.redirect(new URL(stripped + search, req.url), 308) };
    return { pathname: stripped ?? pathname, v2: true };
  }

  if (stripped !== null) return { pathname: stripped, v2: true };

  // Someone previewing v2 followed a plain link: keep them in the preview, unless they asked to leave.
  const leaving = searchParams.get("design") === "classic";
  if (isGet && !leaving && req.cookies.get(DESIGN_COOKIE)?.value === "v2") {
    return { redirect: NextResponse.redirect(new URL(DESIGN_PREFIX + (pathname === "/" ? "" : pathname) + search, req.url), 307) };
  }
  return { pathname, v2: false };
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Before launch (lib/site-mode.ts): the landing page, policies and contact only, with no markdown twins.
  if (comingSoon()) {
    // Built from the public address: behind the tunnel, req.url carries the container's own host.
    if (!openWhileComingSoon(pathname)) return NextResponse.redirect(new URL("/", process.env.NEXT_PUBLIC_SITE_URL || req.url), 307);
    return NextResponse.next();
  }
  const design = designFor(req);
  if ("redirect" in design) return design.redirect;
  const prefixed = DEFAULT_DESIGN !== "v2" && design.v2;

  /** Serve the page at its real path, telling it which design to draw. */
  const pass = (pathname = design.pathname) => {
    const headers = new Headers(req.headers);
    headers.set(DESIGN_HEADER, design.v2 ? "v2" : "classic");
    const url = req.nextUrl.clone();
    url.pathname = pathname;
    const res = pathname === req.nextUrl.pathname ? NextResponse.next({ request: { headers } }) : NextResponse.rewrite(url, { request: { headers } });
    if (prefixed) {
      // Preview addresses stay out of search; the plain address is the canonical one.
      res.headers.set("x-robots-tag", "noindex");
      if (req.cookies.get(DESIGN_COOKIE)?.value !== "v2") res.cookies.set(DESIGN_COOKIE, "v2", { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
    } else if (req.nextUrl.searchParams.get("design") === "classic" && req.cookies.has(DESIGN_COOKIE)) {
      res.cookies.delete(DESIGN_COOKIE);
    }
    return res;
  };

  if (req.method !== "GET" && req.method !== "HEAD") return pass();
  const { path, suffix } = pagePath(design.pathname);
  if (!matchMarkdownRoute(path)) return keepSignedIn(req, pass());

  const format = req.nextUrl.searchParams.get("format");
  const accept = req.headers.get("accept");
  const wantsMd =
    suffix || format === "md" || prefersMarkdown(accept) || (format !== "html" && isAiAgent(req.headers.get("user-agent")));
  // Client-side navigations (RSC fetches) are the app talking to itself, never negotiated away.
  if (!wantsMd && !suffix && !req.headers.has("rsc") && !acceptsPage(accept)) {
    return new NextResponse("Not Acceptable: this page is available as text/html or text/markdown.\n", {
      status: 406,
      headers: { "content-type": "text/plain; charset=utf-8", vary: NEGOTIATION_VARY, "cache-control": "no-store" },
    });
  }
  if (wantsMd) {
    const url = req.nextUrl.clone();
    url.pathname = MARKDOWN_HANDLER_PREFIX + (path === "/" ? "" : path);
    url.searchParams.delete("format");
    return NextResponse.rewrite(url);
  }

  const res = pass();
  // Note: Next replaces Vary on rendered pages with its own value, so this only survives on non-page
  // responses. Dualmark scores that "recommended" check at -5 (their own Next adapter has the same gap).
  res.headers.set("vary", NEGOTIATION_VARY);
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? req.nextUrl.origin;
  res.headers.set("link", `<${new URL(markdownHref(path), origin)}>; rel="alternate"; type="text/markdown"`);
  return keepSignedIn(req, res);
}

export const config = {
  matcher: [
    /*
     * Every page, so a visit anywhere (the host console and account pages included) keeps the person
     * signed in. Skips API routes, Next internals, media, and any path whose last segment has a file
     * extension other than `.md` (robots.txt, sitemap.xml, llms.txt, icons, images…). The markdown
     * twins apply only to the public pages listed in src/lib/markdown/routes.ts.
     */
    "/((?!(?:api|_next|media)(?:/|$))(?!.*\\.(?!md$)[^/]*$).*)",
  ],
};
