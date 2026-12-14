import { requireAdminPage } from "@/lib/guards";
import { listBlogCategoriesAdmin } from "@/services/blog";
import { AdminPage } from "@/components/admin/page-bits";
import { BlogTabs } from "../tabs";
import { CategoryManager } from "./category-manager";

export const metadata = { title: "Blog categories" };

export default async function BlogCategoriesPage() {
  await requireAdminPage();
  const categories = await listBlogCategoriesAdmin();
  return (
    <AdminPage title="Blog" sub="Categories: one per post, each with its own page." wide>
      <BlogTabs active="categories" counts={{ categories: categories.length }} />
      <CategoryManager categories={categories} />
    </AdminPage>
  );
}
