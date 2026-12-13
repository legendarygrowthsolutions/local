import type { Metadata } from "next";
import { abs } from "@/lib/seo";
import { isIndexable } from "@/services/discover";
import { CategoryView, categoryTitle, loadCategory, type CategoryParams, type CategorySearch } from "../category-view";
import { categoryMonthFor, monthMetadata, MonthView } from "../month-view";
import { SITE_NAME } from "@/lib/utils";

export async function generateMetadata({ params }: { params: CategoryParams }): Promise<Metadata> {
  // "/{city}/{category}/december-2026" is the category's month page.
  const month = await categoryMonthFor(params);
  if (month) return monthMetadata(month);
  const { city, category, sub } = await loadCategory(params);
  const title = categoryTitle(category.name, sub?.name, city.name, category.slug === "sports");
  const indexable = await isIndexable(city.slug, `/${city.slug}/${category.slug}/${sub?.slug}`);
  return {
    title,
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
    description: `${title}: dates, prices and instant booking on ${SITE_NAME}`,
    alternates: { canonical: abs(`/${city.slug}/${category.slug}/${sub?.slug}`) },
  };
}

export default async function Page({ params, searchParams }: { params: CategoryParams; searchParams: CategorySearch }) {
  const month = await categoryMonthFor(params);
  if (month) return <MonthView page={month} />;
  return <CategoryView params={params} searchParams={searchParams} />;
}
