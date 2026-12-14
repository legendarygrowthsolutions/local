import { requireAdminPage } from "@/lib/guards";
import { blogEditorOptions } from "@/services/blog";
import { AdminPage } from "@/components/admin/page-bits";
import { PostEditor } from "../post-editor";

export const metadata = { title: "New post" };

export default async function NewBlogPostPage() {
  await requireAdminPage();
  const opts = await blogEditorOptions();
  return (
    <AdminPage title="New post" sub="Saved as a draft. Publish or schedule it from the editor when it's ready." wide>
      <PostEditor post={null} state={null} stats={null} publicHref={null} {...opts} />
    </AdminPage>
  );
}
