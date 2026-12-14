import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { getPublicPost } from "@/services/blog";
import { notFound } from "next/navigation";
import { MdxBody } from "@/lib/blog/mdx";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { blogPostingJsonLd } from "@/lib/seo-blog";
import { Cover } from "@/components/ui/cover";
import { ShareButton } from "@/components/listing/share-button";
import { AuthorAvatar, AuthorBox, BlogBreadcrumb, blogDate, CategoryChip, PostCard } from "@/components/blog/blog-bits";
import { ReadingProgress } from "@/components/blog/reading-progress";

type Params = Promise<{ slug: string }>;

// Shared by generateMetadata and the page, so the post loads (and compiles) once per request.
const loadPost = cache(async (slug: string) => (await getPublicPost(slug)) ?? notFound());

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await loadPost((await params).slug);
  const url = abs(p.path);
  const title = p.post.seoTitle ?? p.post.title;
  const description = p.post.seoDescription ?? p.post.excerpt;
  return {
    title,
    description,
    alternates: { canonical: url },
    authors: [{ name: p.card.author.name, url: abs(p.card.author.href) }],
    keywords: p.post.tags.map((t) => t.name),
    openGraph: {
      title,
      description,
      url,
      type: "article",
      publishedTime: p.post.publishedAt!,
      modifiedTime: p.post.updatedAt,
      authors: [p.card.author.name],
      ...(p.card.category ? { section: p.card.category.name } : {}),
      tags: p.post.tags.map((t) => t.name),
      ...(p.card.cover ? { images: [{ url: abs(p.card.cover), alt: p.card.coverAlt }] } : {}),
    },
    twitter: { card: p.card.cover ? "summary_large_image" : "summary", title, description },
  };
}

export default async function BlogPostPage({ params }: { params: Params }) {
  const p = await loadPost((await params).slug);
  const { post, card, compiled, related } = p;
  const edited = Date.parse(post.updatedAt) - Date.parse(post.publishedAt!) > 24 * 3600_000;
  const crumbs = [
    { name: "Blog", path: "/blog" },
    ...(card.category ? [{ name: card.category.name, path: card.category.href }] : []),
    { name: post.title, path: p.path },
  ];

  return (
    <>
      <ReadingProgress postId={post.id} />
      <main className="mx-auto flex max-w-[1180px] flex-col gap-10 px-5 pb-14 pt-5 md:px-8 md:pt-10">
        <JsonLd data={[blogPostingJsonLd(p), breadcrumbs(crumbs)]} />

        <header className="mx-auto flex w-full max-w-[760px] flex-col gap-4">
          <BlogBreadcrumb trail={[{ name: "Blog", href: "/blog" }, ...(card.category ? [{ name: card.category.name, href: card.category.href }] : [])]} />
          <CategoryChip category={card.category} />
          <h1 className="font-display text-[32px] font-medium leading-[1.06] md:text-[50px]">{post.title}</h1>
          <p className="text-lg leading-relaxed text-ink-2 md:text-[20px]">{post.excerpt}</p>
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-line py-3">
            <div className="flex items-center gap-3">
              <AuthorAvatar author={card.author} size={44} />
              <div className="flex flex-col">
                <Link href={card.author.href} className="text-[15px] font-semibold hover:text-brand-ink">
                  {card.author.name}
                </Link>
                <p className="text-[13px] text-muted">
                  <time dateTime={post.publishedAt!}>{blogDate(post.publishedAt!)}</time>
                  {edited && (
                    <>
                      {" "}
                      · Updated <time dateTime={post.updatedAt}>{blogDate(post.updatedAt)}</time>
                    </>
                  )}{" "}
                  · {compiled.minutes} min read
                </p>
              </div>
            </div>
            <ShareButton title={post.title} text={post.excerpt} />
          </div>
        </header>

        <Cover
          media={card.cover ? [card.cover] : []}
          tone={0}
          icon="BookOpen"
          alt={card.coverAlt}
          priority
          sizes="(max-width: 1180px) 100vw, 1120px"
          className="mx-auto aspect-[2/1] w-full max-w-[1120px] rounded-3xl"
        />

        <div className="mx-auto grid w-full max-w-[1120px] gap-10 lg:grid-cols-[minmax(0,760px)_240px] lg:justify-between">
          <article className="flex min-w-0 flex-col gap-10">
            <div id="post-body">
              <MdxBody post={compiled} />
            </div>

            {post.tags.length > 0 && (
              <ul aria-label="Tags" className="flex flex-wrap gap-2">
                {card.tags.map((t) => (
                  <li key={t.slug}>
                    <Link href={t.href} className="inline-flex h-8 items-center rounded-full bg-field px-3 text-[13px] font-semibold text-ink-2 hover:bg-tint">
                      #{t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <AuthorBox author={card.author} />

            {(p.newer || p.older) && (
              <nav aria-label="More posts" className="grid gap-3 sm:grid-cols-2">
                {p.older ? (
                  <Link href={p.older.href} className="flex flex-col gap-1 rounded-2xl border border-line p-4 hover:bg-field">
                    <span className="flex items-center gap-1 text-xs font-semibold text-muted">
                      <ArrowLeft className="size-3.5" /> Previous
                    </span>
                    <span className="font-semibold leading-snug">{p.older.title}</span>
                  </Link>
                ) : (
                  <span />
                )}
                {p.newer && (
                  <Link href={p.newer.href} className="flex flex-col items-end gap-1 rounded-2xl border border-line p-4 text-right hover:bg-field">
                    <span className="flex items-center gap-1 text-xs font-semibold text-muted">
                      Next <ArrowRight className="size-3.5" />
                    </span>
                    <span className="font-semibold leading-snug">{p.newer.title}</span>
                  </Link>
                )}
              </nav>
            )}
          </article>

          {compiled.toc.length > 1 && (
            <aside className="hidden lg:block">
              <nav aria-labelledby="toc-title" className="sticky top-24 flex flex-col gap-3">
                <p id="toc-title" className="text-xs font-semibold text-muted">
                  On this page
                </p>
                <ol className="flex flex-col gap-2 border-l border-line text-sm">
                  {compiled.toc.map((t) => (
                    <li key={t.id} className={t.depth === 3 ? "pl-6" : "pl-3"}>
                      <a href={`#${t.id}`} className="-ml-px block border-l-2 border-transparent pl-0 leading-snug text-ink-2 hover:text-brand">
                        {t.text}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            </aside>
          )}
        </div>

        {related.length > 0 && (
          <section aria-labelledby="related" className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 border-t border-line pt-10">
            <h2 id="related" className="font-display text-[26px] font-medium">
              Keep reading
            </h2>
            <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((c) => (
                <PostCard key={c.id} card={c} />
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
