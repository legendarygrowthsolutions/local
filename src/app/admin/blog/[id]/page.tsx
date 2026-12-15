import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { repo } from "@/repositories";
import { blogEditorOptions, blogPath, isLive, postState } from "@/services/blog";
import { AdminPage } from "@/components/admin/page-bits";
import { PostEditor } from "../post-editor";
import { realId } from "@/lib/url-id-server";

export const metadata = { title: "Edit post" };

export default async function EditBlogPostPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const id = await realId((await params).id, ["blogPosts"]);
  const [post, opts, stats] = await Promise.all([repo.blog.posts.byId(id), blogEditorOptions(), repo.blog.stats.totals("0000-00-00")]);
  if (!post) notFound();
  return (
    <AdminPage
      title={post.title}
      sub={`/blog/${post.slug}`}
      action={
        <Link href="/admin/blog" className="flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
          <ChevronLeft className="size-4" /> All posts
        </Link>
      }
      wide
    >
      <PostEditor
        key={post.updatedAt + post.status}
        post={post}
        state={postState(post)}
        stats={stats.get(post.id) ?? { views: 0, d25: 0, d50: 0, d75: 0, d100: 0 }}
        publicHref={isLive(post) ? blogPath(post.slug) : null}
        {...opts}
      />
    </AdminPage>
  );
}
