import type { Metadata } from "next";
import Link from "next/link";
import { Rss } from "lucide-react";
import { getBlogHome } from "@/services/blog";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { SITE_NAME } from "@/lib/utils";
import { EmptyBlog, LeadCard, Pager, PostGrid } from "@/components/blog/blog-bits";

type SP = Promise<{ page?: string }>;

const DESCRIPTION = `Stories, guides and news from ${SITE_NAME}: what's on, where to go and how to make the most of a night out.`;

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const page = Number((await searchParams).page) || 1;
  return {
    title: page > 1 ? `Blog · page ${page}` : "Blog",
    description: DESCRIPTION,
    alternates: { canonical: abs(page > 1 ? `/blog?page=${page}` : "/blog"), types: { "application/rss+xml": abs("/blog/rss.xml") } },
    openGraph: { title: `${SITE_NAME} blog`, description: DESCRIPTION, url: abs("/blog"), type: "website" },
  };
}

export default async function BlogHomePage({ searchParams }: { searchParams: SP }) {
  const h = await getBlogHome(Number((await searchParams).page) || 1);
  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-10 px-5 pb-14 pt-6 md:px-8 md:pt-10">
      <JsonLd data={[breadcrumbs([{ name: "Blog", path: "/blog" }])]} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[36px] font-medium leading-none md:text-[52px]">The {SITE_NAME} blog</h1>
          <p className="max-w-xl text-base text-ink-2">{DESCRIPTION}</p>
        </div>
        <a href="/blog/rss.xml" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong px-3.5 text-sm font-semibold hover:bg-field">
          <Rss className="size-4" aria-hidden /> RSS
        </a>
      </header>

      {h.categories.length > 0 && (
        <nav aria-label="Categories" className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:px-0">
          <span className="inline-flex h-9 shrink-0 items-center rounded-full bg-ink px-4 text-sm font-semibold text-surface">All</span>
          {h.categories.map((c) => (
            <Link key={c.slug} href={c.href} className="inline-flex h-9 shrink-0 items-center rounded-full border border-line-strong px-4 text-sm font-semibold hover:bg-field">
              {c.name}
            </Link>
          ))}
        </nav>
      )}

      {h.lead && <LeadCard card={h.lead} />}

      {h.total === 0 && !h.lead ? (
        <EmptyBlog text="No posts yet. Check back soon." />
      ) : (
        h.items.length > 0 && (
          <section aria-labelledby="latest" className="flex flex-col gap-6">
            <h2 id="latest" className="font-display text-[26px] font-medium">
              {h.page > 1 ? "Older posts" : "Latest"}
            </h2>
            <PostGrid cards={h.items} priorityFirst={!h.lead} />
          </section>
        )
      )}
      <Pager path="/blog" page={h.page} pages={h.pages} />
    </main>
  );
}
