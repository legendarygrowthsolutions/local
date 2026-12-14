import { BlogPostInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { saveBlogPost } from "@/services/blog";

/** The cover can arrive as a data URL; the body is up to 50k characters. */
const MAX_BYTES = 4 * 1024 * 1024;

export const POST = route(async (req) => {
  const u = await requireAdmin();
  return { post: await saveBlogPost(u, await body(req, BlogPostInputSchema, MAX_BYTES)) };
});
