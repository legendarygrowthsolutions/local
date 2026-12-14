import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getBlogCategoryPage } from "@/services/blog";
import { BlogArchive, archiveCanonical } from "../../archive";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> };

const load = cache(async (slug: string, page: number) => (await getBlogCategoryPage(slug, page)) ?? notFound());
const args = async (p: Props) => [(await p.params).slug, Number((await p.searchParams).page) || 1] as const;

export async function generateMetadata(props: Props): Promise<Metadata> {
  const [slug, page] = await args(props);
  const c = await load(slug, page);
  return {
    title: `${c.category.name} · Blog`,
    description: c.category.description ?? `Posts about ${c.category.name.toLowerCase()} on the blog.`,
    alternates: { canonical: archiveCanonical(c.path, c.page) },
    ...(c.total === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function BlogCategoryPage(props: Props) {
  const c = await load(...(await args(props)));
  return <BlogArchive kicker="Category" title={c.category.name} intro={c.category.description} path={c.path} page={c.page} pages={c.pages} items={c.items} />;
}
