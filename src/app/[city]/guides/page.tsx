import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { BookOpenText } from "lucide-react";
import { listCityGuides } from "@/services/guides";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { guideDescription } from "@/lib/seo-guides";
import { formatDate, fromISO } from "@/lib/time";
import { Cover } from "@/components/ui/cover";

type Params = Promise<{ city: string }>;

const loadGuides = cache((city: string) => or404(listCityGuides(city)));

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city, guides } = await loadGuides((await params).city);
  const title = `${city.name} city guides: things to do, places to go`;
  return {
    title,
    description: `Local guides to ${city.name}: what to do, where to go and what's on soon, kept up to date with live events and venues.`,
    alternates: { canonical: abs(`/${city.slug}/guides`) },
    // Indexed once at least one guide here is itself indexable.
    ...(guides.some((g) => g.indexable) ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function CityGuidesPage({ params }: { params: Params }) {
  const { city, guides } = await loadGuides((await params).city);
  return (
    <main className="mx-auto flex max-w-[1080px] flex-col gap-6 px-5 pb-12 pt-5 md:gap-8 md:px-8 md:pt-10">
      <JsonLd data={breadcrumbs([{ name: city.name, path: `/${city.slug}` }, { name: "Guides", path: `/${city.slug}/guides` }])} />
      <header className="flex flex-col gap-2">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">{city.name}</p>
        <h1 className="font-display text-[30px] font-extrabold leading-[1.06] md:text-[44px]">City guides</h1>
        <p className="max-w-2xl text-[15px] text-muted">Where to go and what to do in {city.name}, with what&apos;s on sale right now.</p>
      </header>

      {guides.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <BookOpenText className="size-8 text-brand" aria-hidden />
          <p className="font-semibold">No guides for {city.name} yet</p>
          <Link href={`/${city.slug}`} className="text-sm font-bold text-brand hover:underline">
            See what&apos;s on in {city.name} →
          </Link>
        </div>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {guides.map((g, i) => (
            <li key={g.id}>
              <Link href={g.href} className="group flex h-full flex-col gap-3">
                <Cover media={g.cover ? [g.cover] : []} tone={i % 4} icon="BookOpen" alt="" priority={i < 3} sizes="(max-width: 640px) 100vw, 360px" className="aspect-[16/10] rounded-[20px]" />
                <div className="flex flex-col gap-1">
                  <h2 className="font-display text-xl font-extrabold leading-tight group-hover:text-brand-ink">{g.title}</h2>
                  <p className="line-clamp-2 text-sm text-ink-2">{guideDescription(g.intro)}</p>
                  <p className="text-xs text-muted">
                    {g.items} {g.items === 1 ? "pick" : "picks"} · Updated {formatDate(fromISO(g.updatedAt).ymd, true)}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
