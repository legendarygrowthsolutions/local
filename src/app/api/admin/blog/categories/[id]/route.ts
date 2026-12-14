import { BlogCategoryInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { deleteBlogCategory, saveBlogCategory } from "@/services/blog";

export const PUT = route<{ id: string }>(async (req, { params }) => {
  const u = await requireAdmin();
  return { category: await saveBlogCategory(u, await body(req, BlogCategoryInputSchema), (await params).id) };
});

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  const u = await requireAdmin();
  await deleteBlogCategory(u, (await params).id);
  return { ok: true };
});
