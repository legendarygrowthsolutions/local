import { BlogPostInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { deleteBlogPost, saveBlogPost } from "@/services/blog";

const MAX_BYTES = 4 * 1024 * 1024;

export const PUT = route<{ id: string }>(async (req, { params }) => {
  const u = await requireAdmin();
  return { post: await saveBlogPost(u, await body(req, BlogPostInputSchema, MAX_BYTES), (await params).id) };
});

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  const u = await requireAdmin();
  await deleteBlogPost(u, (await params).id);
  return { ok: true };
});
