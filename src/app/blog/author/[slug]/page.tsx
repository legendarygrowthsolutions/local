import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getBlogAuthorPage } from "@/services/blog";
import { abs } from "@/lib/seo";
import { authorProfileJsonLd } from "@/lib/seo-blog";
import { AuthorAvatar, AuthorLinks, BlogBreadcrumb } from "@/components/blog/blog-bits";
import { BlogArchive, archiveCanonical } from "../../archive";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> };

const load = cache(async (slug: string, page: number) => (await getBlogAuthorPage(slug, page)) ?? notFound());
const args = async (p: Props) => [(await p.params).slug, Number((await p.searchParams).page) || 1] as const;

export async function generateMetadata(props: Props): Promise<Metadata> {
  const [slug, page] = await args(props);
  const a = await load(slug, page);
  const description = a.author.bio.slice(0, 160);
  return {
    title: `${a.author.name} · Blog`,
    description,
    alternates: { canonical: archiveCanonical(a.path, a.page) },
    openGraph: { title: a.author.name, description, url: abs(a.path), type: "profile", ...(a.author.avatar ? { images: [abs(a.author.avatar)] } : {}) },
    ...(a.total === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function BlogAuthorPage(props: Props) {
  const a = await load(...(await args(props)));
  const { author } = a;
  return (
    <BlogArchive
      kicker="Author"
      title={author.name}
      path={a.path}
      page={a.page}
      pages={a.pages}
      items={a.items}
      jsonLd={[authorProfileJsonLd(author)]}
      header={
        <header className="flex flex-col gap-5">
          <BlogBreadcrumb trail={[{ name: "Blog", href: "/blog" }, { name: "Authors" }]} />
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <AuthorAvatar author={author} size={112} />
            <div className="flex flex-col gap-2">
              <h1 className="font-display text-[34px] font-medium leading-tight md:text-[46px]">{author.name}</h1>
              {author.role && <p className="text-sm font-semibold text-brand">{author.role}</p>}
              <p className="max-w-2xl whitespace-pre-line text-base leading-relaxed text-ink-2">{author.bio}</p>
              <AuthorLinks links={author.links} />
            </div>
          </div>
          <h2 className="mt-4 font-display text-[24px] font-medium">
            {a.total} {a.total === 1 ? "post" : "posts"} by {author.name.split(" ")[0]}
          </h2>
        </header>
      }
    />
  );
}
