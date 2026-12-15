import type { MetadataRoute } from "next";
import { abs } from "@/lib/seo";

/**
 * Everyone, AI crawlers included, may read public pages, their markdown twins (`.md`), /llms.txt and the
 * public feeds under /api/public/. Signed-in areas, booking, search results and the rest of /api/ stay out.
 * Content-Signal (contentsignals.org): yes to search indexing and to AI answers built from our pages. No
 * ai-train value is set, which expresses no preference; add `ai-train=no` (or `=yes`) as a business decision.
 */
export default function robots(): MetadataRoute.Robots {
  // Staging and preview hosts (SITE_NOINDEX=1 at build time) stay out of search engines entirely.
  if (process.env.SITE_NOINDEX === "1") return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/api/public/", "/llms.txt"],
        disallow: ["/book/", "/me", "/login", "/host/login", "/ops/login", "/onboarding", "/api/", "/*/search"],
        other: { "Content-Signal": "search=yes, ai-input=yes" },
      },
    ],
    sitemap: abs("/sitemap.xml"),
  };
}
