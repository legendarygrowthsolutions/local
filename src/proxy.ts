import { NextResponse, type NextRequest } from "next/server";
import { MARKDOWN_HANDLER_PREFIX, markdownHref, matchMarkdownRoute, pagePath, prefersMarkdown } from "@/lib/markdown/routes";

/**
 * Markdown twins (content negotiation on the same URL). For public page URLs listed in
 * src/lib/markdown/routes.ts:
 * - `Accept: text/markdown` (preferred over text/html), `?format=md` or a `.md` suffix → rewrite to the
 *   markdown route handler (the URL the client sees doesn't change);
 * - otherwise the HTML page renders as usual, advertising the twin with `Link: <…>; rel="alternate"`.
 * Anything else passes straight through.
 */
export function proxy(req: NextRequest) {
  if (req.method !== "GET" && req.method !== "HEAD") return NextResponse.next();
  const { path, suffix } = pagePath(req.nextUrl.pathname);
  if (!matchMarkdownRoute(path)) return NextResponse.next();

  const wantsMd = suffix || req.nextUrl.searchParams.get("format") === "md" || prefersMarkdown(req.headers.get("accept"));
  if (wantsMd) {
    const url = req.nextUrl.clone();
    url.pathname = MARKDOWN_HANDLER_PREFIX + (path === "/" ? "" : path);
    url.searchParams.delete("format");
    return NextResponse.rewrite(url);
  }

  const res = NextResponse.next();
  res.headers.set("vary", "Accept");
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? req.nextUrl.origin;
  res.headers.set("link", `<${new URL(markdownHref(path), origin)}>; rel="alternate"; type="text/markdown"`);
  return res;
}

export const config = {
  matcher: [
    /*
     * Public pages only. Skips API routes, Next internals, signed-in areas (admin, host console, me,
     * booking, login, onboarding), media, legal, and any path whose last segment has a file extension
     * other than `.md` (robots.txt, sitemap.xml, llms.txt, icons, images…).
     */
    "/((?!(?:api|_next|admin|host|me|book|login|onboarding|media|legal)(?:/|$))(?!.*\\.(?!md$)[^/]*$).*)",
  ],
};
