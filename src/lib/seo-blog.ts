import "server-only";
import type { BlogAuthorView, PublicBlogPost } from "@/services/blog";
import { abs, istISO } from "@/lib/seo";
import { SITE_NAME, SITE_URL } from "@/lib/utils";

type Json = Record<string, unknown>;

/** BlogPosting for a post page: author as a Person with their profile page, the site as publisher. */
export function blogPostingJsonLd(p: PublicBlogPost): Json {
  const url = abs(p.path);
  const a = p.card.author;
  const sameAs = Object.values(a.links).filter(Boolean);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${url}#post`,
    headline: (p.post.seoTitle ?? p.post.title).slice(0, 110),
    description: p.post.seoDescription ?? p.post.excerpt,
    author: { "@type": "Person", name: a.name, url: abs(a.href), ...(a.role ? { jobTitle: a.role } : {}), ...(a.avatar ? { image: abs(a.avatar) } : {}), ...(sameAs.length ? { sameAs } : {}) },
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    datePublished: istISO(p.post.publishedAt!),
    dateModified: istISO(p.post.updatedAt),
    ...(p.card.cover ? { image: [abs(p.card.cover)] } : {}),
    mainEntityOfPage: url,
    wordCount: p.compiled.words,
    timeRequired: `PT${p.compiled.minutes}M`,
    ...(p.card.category ? { articleSection: p.card.category.name } : {}),
    ...(p.post.tags.length ? { keywords: p.post.tags.map((t) => t.name).join(", ") } : {}),
  };
}

/** ProfilePage for an author page. */
export function authorProfileJsonLd(a: BlogAuthorView): Json {
  const sameAs = Object.values(a.links).filter(Boolean);
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    mainEntity: {
      "@type": "Person",
      name: a.name,
      url: abs(a.href),
      description: a.bio,
      ...(a.role ? { jobTitle: a.role } : {}),
      ...(a.avatar ? { image: abs(a.avatar) } : {}),
      ...(sameAs.length ? { sameAs } : {}),
    },
  };
}
