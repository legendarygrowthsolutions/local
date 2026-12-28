import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { abs } from "@/lib/seo";
import { loadWindowPage, WINDOW_LABEL, type TimeWindow } from "@/services/time-pages";
import { BrowseByDate, TimeView } from "./time-view";

const EMPTY_WHEN: Record<TimeWindow, string> = { today: "today", tomorrow: "tomorrow", "this-weekend": "this weekend", "this-week": "this week" };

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
      blurb={w === "today" || w === "tomorrow" ? `Shows, workshops and meetups you can book in ${city.name}.` : `Everything on in ${city.name}, soonest first.`}
      crumbs={[
        { name: city.name, path: `/${city.slug}` },
        { name: WINDOW_LABEL[w], path: page.path },
      ]}
      path={page.path}
      items={page.items}
      dateNav={<BrowseByDate city={city.slug} active={w} windows={["today", "tomorrow", "this-weekend", "this-week"]} extra={page.newYear} />}
      empty={{
        title: `No events ${EMPTY_WHEN[w]}. Maybe it's time to go out and play.`,
        body: `Courts and turfs in ${city.name} are open every day, and you can book one by the hour.`,
        action: { href: `/${city.slug}/sports`, label: "Find a court" },
      }}
    />
  );
}
