import { BlogCategoryInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { saveBlogCategory } from "@/services/blog";

export const POST = route(async (req) => {
  const u = await requireAdmin();
  return { category: await saveBlogCategory(u, await body(req, BlogCategoryInputSchema)) };
});
