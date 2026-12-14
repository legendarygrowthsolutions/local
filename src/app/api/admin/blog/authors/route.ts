import { BlogAuthorInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { saveBlogAuthor } from "@/services/blog";

/** The photo can arrive as a data URL. */
const MAX_BYTES = 2 * 1024 * 1024;

export const POST = route(async (req) => {
  const u = await requireAdmin();
  return { author: await saveBlogAuthor(u, await body(req, BlogAuthorInputSchema, MAX_BYTES)) };
});
