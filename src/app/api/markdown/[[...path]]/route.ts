import type { NextRequest } from "next/server";
import { markdownResponse } from "@/lib/markdown";
import { estimateTokens, markdownHeaders } from "@/lib/markdown/routes";

/**
 * Markdown twins of public pages. Not linked anywhere: src/proxy.ts rewrites `Accept: text/markdown`,
 * `?format=md` and `.md` requests for public page URLs here, so clients keep the page's own URL.
 */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path?: string[] }> };

async function handle(req: NextRequest, { params }: Ctx) {
  const { path } = await params;
  const pathname = "/" + (path ?? []).join("/");
  const sp = new URLSearchParams(req.nextUrl.searchParams);
  sp.delete("format");
  try {
    return await markdownResponse(pathname, sp, req.method);
  } catch (e) {
    console.error(e);
    const body = "# Something went wrong\n\nPlease try again shortly.\n";
    return new Response(req.method === "HEAD" ? null : body, {
      status: 500,
      headers: { ...markdownHeaders("no-store"), "x-markdown-tokens": String(estimateTokens(body)) },
    });
  }
}

export const GET = handle;
export const HEAD = handle;
