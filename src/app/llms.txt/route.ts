import { buildLlmsTxt } from "@/lib/markdown/llms";

// Built from the database at request time (builds don't need a database), then held in memory and
// sent with a cache header; see buildLlmsTxt.
export const dynamic = "force-dynamic";

export async function GET() {
  const body = await buildLlmsTxt();
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
      "x-content-type-options": "nosniff",
    },
  });
}
