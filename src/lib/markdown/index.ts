import "server-only";
import { ServiceError } from "@/services/errors";
import { MARKDOWN_RENDERERS } from "./renderers";
import { matchMarkdownRoute, pagePath } from "./routes";
import { absUrl } from "./format";

export const MARKDOWN_CONTENT_TYPE = "text/markdown; charset=utf-8";

export interface MarkdownResult {
  status: 200 | 404;
  body: string;
  /** The HTML page this is a twin of (absolute), for the canonical Link header. */
  canonical: string | null;
}

const notFoundDoc = (path: string) =>
  `# Not found\n\nThere is no page at ${absUrl(path)}.\n\n- Site index for agents: ${absUrl("/llms.txt")}\n- Home: ${absUrl("/")}\n`;

/** Render the markdown twin of a public page path (`/nagpur/e/foo`, or `/nagpur/e/foo.md`). */
export async function renderMarkdown(pathname: string, searchParams = new URLSearchParams(), now = new Date()): Promise<MarkdownResult> {
  const { path } = pagePath(pathname);
  const match = matchMarkdownRoute(path);
  if (!match) return { status: 404, body: notFoundDoc(path), canonical: null };
  try {
    const body = await MARKDOWN_RENDERERS[match.id](match.params, { searchParams, now });
    if (body === null) return { status: 404, body: notFoundDoc(path), canonical: null };
    return { status: 200, body, canonical: absUrl(path) };
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) return { status: 404, body: notFoundDoc(path), canonical: null };
    throw e;
  }
}

/** The HTTP response for a markdown twin. */
export async function markdownResponse(pathname: string, searchParams: URLSearchParams, method = "GET"): Promise<Response> {
  const r = await renderMarkdown(pathname, searchParams);
  const headers = new Headers({
    "content-type": MARKDOWN_CONTENT_TYPE,
    vary: "Accept",
    "cache-control": r.status === 200 ? "public, max-age=300" : "no-store",
    "x-content-type-options": "nosniff",
  });
  // The HTML page is canonical, so `.md` / `?format=md` URLs don't compete with it in search.
  if (r.canonical) headers.set("link", `<${r.canonical}>; rel="canonical"; type="text/html"`);
  // Rough token hint some agents read before fetching the whole thing.
  headers.set("x-markdown-tokens", String(Math.ceil(r.body.length / 4)));
  return new Response(method === "HEAD" ? null : r.body, { status: r.status, headers });
}

export { matchMarkdownRoute, markdownHref, pagePath, prefersMarkdown, MARKDOWN_ROUTES } from "./routes";
