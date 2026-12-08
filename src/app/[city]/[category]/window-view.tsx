import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { abs } from "@/lib/seo";
import { loadWindowPage, WINDOW_LABEL, type TimeWindow } from "@/services/time-pages";
import { BrowseByDate, TimeView } from "./time-view";

/** Shared by /{city}/today, /tomorrow, /this-weekend and /this-week. One load per request. */
const getWindowPage = cache((city: string, w: TimeWindow) => loadWindowPage(city, w));

export async function windowMetadata(citySlug: string, w: TimeWindow): Promise<Metadata> {
  const page = await getWindowPage(citySlug, w);
  if (!page) notFound();
  return {
    title: page.title,
    description: page.description,
    ...(page.indexable ? {} : { robots: { index: false, follow: true } }),
    alternates: { canonical: abs(page.path) },
  };
}

export async function WindowView({ citySlug, w }: { citySlug: string; w: TimeWindow }) {
  const page = await getWindowPage(citySlug, w);
  if (!page) notFound();
  const { city } = page;
  return (
    <TimeView
      city={city.slug}
      title={page.title}
      blurb={w === "today" || w === "tomorrow" ? `Shows, workshops, meetups and courts you can book in ${city.name}.` : `Everything on in ${city.name}, soonest first, plus courts and turfs open every day.`}
      crumbs={[
        { name: city.name, path: `/${city.slug}` },
        { name: WINDOW_LABEL[w], path: page.path },
      ]}
      path={page.path}
      items={page.items}
      dateNav={<BrowseByDate city={city.slug} active={w} windows={["today", "tomorrow", "this-weekend", "this-week"]} />}
      empty={{
        title: "Nothing listed for these dates yet",
        body: "Hosts add new dates every week. Try another day, or see the whole month.",
      }}
    />
  );
}
