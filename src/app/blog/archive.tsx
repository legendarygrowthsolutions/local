import type { BlogCard } from "@/services/blog";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { BlogBreadcrumb, EmptyBlog, Pager, PostGrid } from "@/components/blog/blog-bits";

/** Shared layout for the category, tag and author archives. */
export function BlogArchive({
  kicker,
  title,
  intro,
  path,
  page,
  pages,
  items,
  header,
  jsonLd = [],
}: {
  kicker: string;
  title: string;
  intro?: string | null;
  path: string;
  page: number;
  pages: number;
  items: BlogCard[];
  header?: React.ReactNode;
  jsonLd?: Record<string, unknown>[];
}) {
  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-10 px-5 pb-14 pt-6 md:px-8 md:pt-10">
      <JsonLd data={[...jsonLd, breadcrumbs([{ name: "Blog", path: "/blog" }, { name: title, path }])]} />
      {header ?? (
        <header className="flex flex-col gap-3">
          <BlogBreadcrumb trail={[{ name: "Blog", href: "/blog" }, { name: kicker }]} />
          <h1 className="font-display text-[34px] font-medium leading-tight md:text-[46px]">{title}</h1>
          {intro && <p className="max-w-2xl text-base leading-relaxed text-ink-2 md:text-[17px]">{intro}</p>}
        </header>
      )}
      {items.length ? <PostGrid cards={items} priorityFirst /> : <EmptyBlog text="No posts here yet." />}
      <Pager path={path} page={page} pages={pages} />
    </main>
  );
}

export const archiveCanonical = (path: string, page: number) => abs(page > 1 ? `${path}?page=${page}` : path);
