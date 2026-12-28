import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { abs } from "@/lib/seo";
import { resolveCategory } from "@/services/catalog";
import { currentMonthSlug, isMonthSlug, loadMonthPage, monthInfo, MONTH_PREFIX } from "@/services/time-pages";
import { categoryTitle } from "./category-view";
import { BrowseByDate, TimeView } from "./time-view";

/** One load per request, shared by generateMetadata and the page. */
export const getMonthPage = cache(async (city: string, month: string, category?: string) => {
  if (!category) return loadMonthPage(city, month);
  const resolved = await resolveCategory(category);
  if (!resolved) return null;
  const name = resolved.category.name;
  return loadMonthPage(city, month, {
    category,
    // "Events" × month would read exactly like the city-wide month page, so it's named differently.
    base: (cityName) => (category === "events" ? `Shows & live events in ${cityName}` : categoryTitle(name, undefined, cityName, false)),
  });
});

/**
 * "/{city}/{category}/{sub}" also serves "/{city}/{category}/december-2026": when the segment
 * looks like a month and isn't a real subcategory, return that month page (or 404); else null.
 */
export async function categoryMonthFor(params: Promise<{ city: string; category: string; sub?: string }>) {
  const { city, category, sub } = await params;
  if (!sub || !isMonthSlug(sub)) return null;
  if (await resolveCategory(category, sub)) return null;
  const page = await getMonthPage(city, sub, category);
  if (!page) notFound();
  return page;
}

type MonthPage = NonNullable<Awaited<ReturnType<typeof getMonthPage>>>;

export function monthMetadata(page: MonthPage): Metadata {
  return {
    title: page.title,
    description: page.description,
    ...(page.indexable ? {} : { robots: { index: false, follow: true } }),
    alternates: { canonical: abs(page.path) },
  };
}

export function MonthView({ page }: { page: MonthPage }) {
  const { city, info, category } = page;
  const base = category ? `/${city.slug}/${category.slug}` : `/${city.slug}/${MONTH_PREFIX}`;
  const current = currentMonthSlug();
  const label = (slug: string) => monthInfo(slug)?.label ?? slug;
  const crumbs = [
    { name: city.name, path: `/${city.slug}` },
    ...(category ? [{ name: category.name, path: `/${city.slug}/${category.slug}` }] : []),
    { name: info.label, path: page.path },
  ];
  const past = info.status === "past";
  const what = category ? category.name.toLowerCase() : "events";
  return (
    <TimeView
      city={city.slug}
      title={page.title}
      blurb={
        past
          ? `A look back at ${info.label}. These are still on, with new dates coming up.`
          : `${category ? category.name : "Shows, workshops, meetups and more"} in ${city.name} with a date in ${info.name}, soonest first.`
      }
      crumbs={crumbs}
      path={page.path}
      items={page.items}
      dateNav={
        <BrowseByDate
          city={city.slug}
          active={info.slug === current ? current : undefined}
          windows={["today", "tomorrow", "this-weekend", "this-week"]}
          monthHref={`${base}/${current}`}
          extra={page.newYear}
        />
      }
      monthNav={{
        prev: info.prev ? { href: `${base}/${info.prev}`, label: label(info.prev) } : null,
        next: info.next ? { href: `${base}/${info.next}`, label: label(info.next) } : null,
      }}
      empty={
        past
          ? {
              title: `${info.name} has wrapped up`,
              body: `Nothing from ${info.label} is still listed. Here's what's on this month.`,
              action: { href: `${base}/${current}`, label: `See ${label(current)}` },
            }
          : {
              title: `No ${what} listed for ${info.name} yet`,
              body: "Hosts add new dates every week. Check back soon, or see what's on this weekend.",
              action: { href: `/${city.slug}/this-weekend`, label: "This weekend" },
            }
      }
    />
  );
}
