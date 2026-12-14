import { BlogDepthInputSchema } from "@/contracts";
import { body, clientIp, route } from "@/lib/api/handler";
import { recordBlogDepth } from "@/services/blog";
import { rateLimit } from "@/services/rate-limit";

const BOT = /bot|crawl|spider|slurp|preview|lighthouse|headless/i;

/**
 * Scroll-depth beacon from blog posts: a page view (depth 0) and readers passing 25 / 50 / 75 / 100%.
 * The page sends each milestone at most once per post per browser session. Rate-limited per IP.
 */
export const POST = route(async (req) => {
  const { postId, depth } = await body(req, BlogDepthInputSchema, 1024);
  if (BOT.test(req.headers.get("user-agent") ?? "")) return { ok: true };
  await rateLimit(`blog-depth:${clientIp(req)}`, 120, 10 * 60 * 1000);
  await recordBlogDepth(postId, depth);
  return { ok: true };
});
