import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { ShareButton } from "@/components/listing/share-button";
import { Fireworks, YearClock } from "@/components/new-year/new-year-art";
import { abs, JsonLd } from "@/lib/seo";
import { loadNewYearPage } from "@/services/time-pages";
import { TimeView } from "../[category]/time-view";

type Params = Promise<{ city: string }>;

// Shared by generateMetadata and the page, so the data loads once per request.
const getPage = cache((city: string) => loadNewYearPage(city));

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const page = await getPage((await params).city);
  if (!page) notFound();
  const url = abs(page.path);
  return {
    title: page.title,
    description: page.description,
    ...(page.indexable ? {} : { robots: { index: false, follow: true } }),
    alternates: { canonical: url },
    openGraph: { title: page.title, description: page.description, url, type: "website" },
  };
}

export default async function NewYearPage({ params }: { params: Params }) {
  const page = await getPage((await params).city);
  if (!page) notFound();
  const { city, year, faq } = page;
  return (
    <TimeView
      city={city.slug}
      title={page.title}
      crumbs={[
        { name: city.name, path: `/${city.slug}` },
        { name: `New Year ${year}`, path: page.path },
      ]}
      path={page.path}
      items={page.items}
      hero={
        <header className="px-4 md:px-0">
          <div className="relative overflow-hidden rounded-[28px] bg-plum text-cream ring-1 ring-cream/15 md:rounded-[40px]">
            <Fireworks />
            <div className="relative flex flex-col gap-6 p-5 md:gap-8 md:p-12">
              <div className="flex items-center justify-between">
                <Link href={`/${city.slug}`} className="-ml-1 inline-flex min-h-11 items-center gap-1 pr-3 text-sm font-medium text-cream/85 hover:text-cream">
                  <ChevronLeft className="size-5" aria-hidden /> {city.name}
                </Link>
                <ShareButton title={page.title} url={abs(page.path)} />
              </div>
              <YearClock year={year} className="mt-4 text-[112px] md:mt-6 md:text-[200px]" />
              <div className="flex flex-col items-start gap-3">
                {page.countdown && <p className="rounded-full bg-tangerine px-3.5 py-1.5 text-sm font-semibold text-plum">{page.countdown}</p>}
                <h1 className="font-display text-[32px] font-medium leading-[1.05] md:text-[56px]">
                  New Year parties in {city.name} {year}
                </h1>
                <p className="max-w-[640px] text-[15px] leading-relaxed text-cream/85 md:text-lg">{page.intro}</p>
              </div>
            </div>
          </div>
        </header>
      }
      empty={{
        title: "No New Year parties listed yet",
        body: `Organisers usually add them closer to the day. Until then, see what's on in ${city.name} this week.`,
        action: { href: `/${city.slug}/this-week`, label: "This week" },
      }}
    >
      {faq.length > 0 && (
        <section aria-labelledby="new-year-faq" className="flex max-w-[860px] flex-col gap-3 px-5 pt-8 md:px-0">
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
            }}
          />
          <h2 id="new-year-faq" className="font-display text-xl font-medium md:text-[28px]">
            Questions people ask
          </h2>
          <div className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
            {faq.map((f, i) => (
              <details key={f.q} className="px-4 py-3" open={i === 0}>
                <summary className="cursor-pointer list-none font-semibold marker:hidden">{f.q}</summary>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      )}
    </TimeView>
  );
}
