import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/session-cookie";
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

export function proxy(req: NextRequest) {
  if (req.method !== "GET" && req.method !== "HEAD") return NextResponse.next();
  const { path, suffix } = pagePath(req.nextUrl.pathname);
  if (!matchMarkdownRoute(path)) return keepSignedIn(req, NextResponse.next());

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

  const res = NextResponse.next();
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
