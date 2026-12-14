import { requireAdminPage } from "@/lib/guards";
import { listBlogAuthorsAdmin } from "@/services/blog";
import { AdminPage } from "@/components/admin/page-bits";
import { BlogTabs } from "../tabs";
import { AuthorManager } from "./author-manager";

export const metadata = { title: "Blog authors" };

export default async function BlogAuthorsPage() {
  await requireAdminPage();
  const authors = await listBlogAuthorsAdmin();
  return (
    <AdminPage title="Blog" sub="Authors: their photo, role and bio appear on every post they write." wide>
      <BlogTabs active="authors" counts={{ authors: authors.length }} />
      <AuthorManager authors={authors} />
    </AdminPage>
  );
}
