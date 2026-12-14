import { BlogPostStatusInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { setBlogPostStatus } from "@/services/blog";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const u = await requireAdmin();
  const { status } = await body(req, BlogPostStatusInputSchema);
  return { post: await setBlogPostStatus(u, (await params).id, status) };
});
