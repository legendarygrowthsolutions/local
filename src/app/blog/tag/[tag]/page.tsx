import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getBlogTagPage } from "@/services/blog";
import { BlogArchive, archiveCanonical } from "../../archive";

type Props = { params: Promise<{ tag: string }>; searchParams: Promise<{ page?: string }> };

const load = cache(async (slug: string, page: number) => (await getBlogTagPage(slug, page)) ?? notFound());
const args = async (p: Props) => [(await p.params).tag, Number((await p.searchParams).page) || 1] as const;

export async function generateMetadata(props: Props): Promise<Metadata> {
  const [slug, page] = await args(props);
  const t = await load(slug, page);
  return {
    title: `#${t.tag.name} · Blog`,
    description: `Blog posts tagged ${t.tag.name}.`,
    alternates: { canonical: archiveCanonical(t.path, t.page) },
  };
}

export default async function BlogTagPage(props: Props) {
  const t = await load(...(await args(props)));
  return (
    <BlogArchive
      kicker="Tag"
      title={`#${t.tag.name}`}
      intro={`${t.total} ${t.total === 1 ? "post" : "posts"} tagged ${t.tag.name}.`}
      path={t.path}
      page={t.page}
      pages={t.pages}
      items={t.items}
    />
  );
}
