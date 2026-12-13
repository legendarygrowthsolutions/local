import type { Metadata } from "next";
import { abs } from "@/lib/seo";
import { isIndexable } from "@/services/discover";
import { CategoryView, categoryTitle, loadCategory, type CategoryParams, type CategorySearch } from "./category-view";
import { SITE_NAME } from "@/lib/utils";

export async function generateMetadata({ params }: { params: CategoryParams }): Promise<Metadata> {
  const { city, category } = await loadCategory(params);
  const title = categoryTitle(category.name, undefined, city.name, category.slug === "sports");
  const indexable = await isIndexable(city.slug, `/${city.slug}/${category.slug}`);
  return {
    title,
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
    description: `${title}: dates, prices and booking on ${SITE_NAME}. ${category.blurb ?? ""}`.trim(),
    alternates: { canonical: abs(`/${city.slug}/${category.slug}`) },
  };
}

export default function Page({ params, searchParams }: { params: CategoryParams; searchParams: CategorySearch }) {
  return <CategoryView params={params} searchParams={searchParams} />;
}
