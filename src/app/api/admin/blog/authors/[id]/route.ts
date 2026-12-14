import { BlogAuthorInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { deleteBlogAuthor, saveBlogAuthor } from "@/services/blog";

const MAX_BYTES = 2 * 1024 * 1024;

export const PUT = route<{ id: string }>(async (req, { params }) => {
  const u = await requireAdmin();
  return { author: await saveBlogAuthor(u, await body(req, BlogAuthorInputSchema, MAX_BYTES), (await params).id) };
});

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  const u = await requireAdmin();
  await deleteBlogAuthor(u, (await params).id);
  return { ok: true };
});
