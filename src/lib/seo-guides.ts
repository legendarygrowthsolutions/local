import type { PublicGuide } from "@/services/guides";
import { abs, istISO } from "@/lib/seo";
import { SITE_NAME, SITE_URL } from "@/lib/utils";

/**
 * JSON-LD for city guide pages (Article, ItemList, FAQPage). Built from the same resolved items the
 * page renders, so the numbered list and the structured data can't disagree.
 */

type Json = Record<string, unknown>;

/** First paragraph of the intro, trimmed to a meta-description length on a word boundary. */
export function guideDescription(intro: string, max = 160) {
  const first = intro.split(/\n\s*\n/)[0].replace(/^- /gm, "").replace(/\s+/g, " ").trim();
  if (first.length <= max) return first;
  const cut = first.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 80 ? cut.lastIndexOf(" ") : cut.length)}…`;
}

export function guideArticleJsonLd(p: PublicGuide): Json {
  const url = abs(p.path);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${url}#article`,
    headline: p.guide.title.slice(0, 110),
    description: guideDescription(p.guide.intro),
    author: { "@type": "Person", name: p.guide.authorName },
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    ...(p.guide.publishedAt ? { datePublished: istISO(p.guide.publishedAt) } : {}),
    dateModified: istISO(p.guide.updatedAt),
    ...(p.cover ? { image: [abs(p.cover)] } : {}),
    mainEntityOfPage: url,
    about: { "@type": "City", name: p.city.name },
  };
}

export function guideItemListJsonLd(p: PublicGuide): Json {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": `${abs(p.path)}#items`,
    name: p.guide.title,
    itemListOrder: "https://schema.org/ItemListOrderAscending",
    numberOfItems: p.items.length,
    itemListElement: p.items.map((it) =>
      it.kind === "place"
        ? {
            "@type": "ListItem",
            position: it.n,
            item: {
              "@type": "Place",
              name: it.name,
              description: it.blurb,
              ...(it.address || it.areaName
                ? { address: { "@type": "PostalAddress", ...(it.address ? { streetAddress: it.address } : {}), addressLocality: p.city.name, addressRegion: p.city.state, addressCountry: "IN" } }
                : {}),
              ...(it.lat != null && it.lng != null ? { geo: { "@type": "GeoCoordinates", latitude: it.lat, longitude: it.lng } } : {}),
              ...(it.image ? { image: abs(it.image) } : {}),
              hasMap: it.mapsHref,
            },
          }
        : { "@type": "ListItem", position: it.n, name: it.name, url: abs(it.href) },
    ),
  };
}

/** FAQPage, or null when the guide has no questions. */
export function guideFaqJsonLd(p: PublicGuide): Json | null {
  if (!p.guide.faq.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: p.guide.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}
