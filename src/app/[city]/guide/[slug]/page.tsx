import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { ExternalLink, MapPin } from "lucide-react";
import { getPublicGuide } from "@/services/guides";
import { or404 } from "@/lib/or404";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { guideArticleJsonLd, guideDescription, guideFaqJsonLd, guideItemListJsonLd } from "@/lib/seo-guides";
import { formatDate, fromISO } from "@/lib/time";
import { Cover } from "@/components/ui/cover";
import { ListingCard } from "@/components/listing/listing-card";
import { RailHeader, RailTrack } from "@/components/listing/rail";
import { ShareButton } from "@/components/listing/share-button";
import { PlainText } from "./plain-text";

type Params = Promise<{ city: string; slug: string }>;

// Shared by generateMetadata and the page, so the data loads once per request.
const loadGuide = cache((city: string, slug: string) => or404(getPublicGuide(city, slug)));
async function load(params: Params) {
  const { city, slug } = await params;
  return loadGuide(city, slug);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await load(params);
  const url = abs(p.path);
  const description = guideDescription(p.guide.intro);
  return {
    title: p.guide.title,
    description,
    alternates: { canonical: url },
    // Thin guides still render, but stay out of the index until they have enough live items.
    ...(p.indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: {
      title: p.guide.title,
      description,
      url,
      type: "article",
      ...(p.guide.publishedAt ? { publishedTime: p.guide.publishedAt } : {}),
      modifiedTime: p.guide.updatedAt,
      authors: [p.guide.authorName],
      ...(p.cover ? { images: [abs(p.cover)] } : {}),
    },
  };
}

export default async function GuidePage({ params }: { params: Params }) {
  const p = await load(params);
  const { city, guide, category, items, related } = p;
  const updated = formatDate(fromISO(guide.updatedAt).ymd, true);
  const crumbs = [
    { name: city.name, path: `/${city.slug}` },
    { name: "Guides", path: `/${city.slug}/guides` },
    { name: guide.title, path: p.path },
  ];
  const faq = guideFaqJsonLd(p);

  return (
    <main className="mx-auto flex max-w-[860px] flex-col gap-8 px-5 pb-12 pt-5 md:gap-10 md:px-8 md:pt-10">
      <JsonLd data={[guideArticleJsonLd(p), guideItemListJsonLd(p), ...(faq ? [faq] : []), breadcrumbs(crumbs)]} />

      <header className="flex flex-col gap-4">
        <nav aria-label="Breadcrumb" className="text-[13px] text-muted">
          <Link href={`/${city.slug}`} className="hover:text-ink">
            {city.name}
          </Link>
          <span aria-hidden> / </span>
          <Link href={`/${city.slug}/guides`} className="hover:text-ink">
            Guides
          </Link>
        </nav>
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">
          City guide{category ? ` · ${category.name}` : ""} · {city.name}
        </p>
        <h1 className="font-display text-[30px] font-extrabold leading-[1.06] md:text-[48px]">{guide.title}</h1>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            By <span className="font-semibold text-ink">{guide.authorName}</span> · Updated <time dateTime={guide.updatedAt}>{updated}</time>
          </p>
          <ShareButton title={guide.title} />
        </div>
        {p.cover && <Cover media={[p.cover]} tone={0} icon="Sparkles" alt="" priority sizes="(max-width: 860px) 100vw, 860px" className="aspect-[16/9] w-full rounded-[24px]" />}
        <PlainText text={guide.intro} className="flex flex-col gap-3 text-[16px] leading-relaxed text-ink-2 md:text-[17px]" />
      </header>

      <section aria-labelledby="guide-list" className="flex flex-col gap-3">
        <h2 id="guide-list" className="sr-only">
          The list
        </h2>
        <ol className="flex flex-col gap-8">
          {items.map((it) => (
            <li key={it.id} className="flex flex-col gap-3 border-t border-line pt-6">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink font-display text-lg font-extrabold text-white" aria-hidden>
                  {it.n}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="font-display text-[22px] font-extrabold leading-tight md:text-[26px]">
                    <span className="sr-only">{it.n}. </span>
                    {it.kind === "place" ? (
                      it.name
                    ) : (
                      <Link href={it.href} className="hover:text-brand-ink">
                        {it.name}
                      </Link>
                    )}
                  </h3>
                  {it.kind === "place" && (it.areaName || it.address) && (
                    <p className="flex items-center gap-1.5 text-sm text-muted">
                      <MapPin className="size-4 shrink-0" aria-hidden /> {[it.address, it.areaName].filter(Boolean).join(", ")}
                    </p>
                  )}
                </div>
              </div>
              <PlainText text={it.blurb} className="flex flex-col gap-2 text-[15px] leading-relaxed text-ink-2" />
              {it.kind === "place" ? (
                <>
                  {it.image && <Cover media={[it.image]} tone={it.n % 4} icon="Landmark" alt={it.name} sizes="(max-width: 860px) 100vw, 860px" className="aspect-[16/9] w-full rounded-[18px]" />}
                  <a href={it.mapsHref} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 text-sm font-bold text-brand hover:underline">
                    <ExternalLink className="size-4" aria-hidden /> Open in Google Maps
                  </a>
                </>
              ) : (
                <div className="max-w-[520px]">
                  <ListingCard card={it.card} layout="row" />
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>

      {related.length > 0 && (
        <section aria-labelledby="rail-happening-soon" className="-mx-5 flex flex-col gap-3 md:mx-0 md:gap-4">
          <RailHeader id="rail-happening-soon" title="Happening soon" href={category ? `/${city.slug}/${category.slug}` : undefined} />
          <RailTrack items={related} />
        </section>
      )}

      {guide.faq.length > 0 && (
        <section aria-labelledby="guide-faq" className="flex flex-col gap-3">
          <h2 id="guide-faq" className="font-display text-xl font-extrabold md:text-[28px]">
            Questions people ask
          </h2>
          <div className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
            {guide.faq.map((f, i) => (
              <details key={i} className="group px-4 py-3" open={i === 0}>
                <summary className="cursor-pointer list-none font-semibold marker:hidden">{f.q}</summary>
                <PlainText text={f.a} className="mt-2 flex flex-col gap-2 text-[15px] leading-relaxed text-ink-2" />
              </details>
            ))}
          </div>
        </section>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6 text-sm text-muted">
        <span>
          Written by <span className="font-semibold text-ink">{guide.authorName}</span> · Updated {updated}
        </span>
        <Link href={`/${city.slug}/guides`} className="font-bold text-brand hover:underline">
          More {city.name} guides →
        </Link>
      </footer>
    </main>
  );
}
