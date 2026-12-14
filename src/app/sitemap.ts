import type { MetadataRoute } from "next";
import { allIndexablePaths, type SitemapPath } from "@/services/discover";
import { abs } from "@/lib/seo";
import { timePageIndexablePaths } from "@/services/time-pages";
import { guideIndexablePaths } from "@/services/guides";
import { placesIndexablePaths } from "@/services/places-seo";
import { blogIndexablePaths } from "@/services/blog";
import { comingSoon } from "@/lib/site-mode";
import { POLICIES, policyHref } from "@/lib/legal";

// Built from the database at request time (builds run without one). Building it loads every city's
// cards several times over, so the result is kept in memory for an hour: crawlers fetch sitemaps
// often, and an hour's delay before a new page appears doesn't matter.
export const dynamic = "force-dynamic";

const TTL_MS = 60 * 60 * 1000;
let cached: { at: number; entries: MetadataRoute.Sitemap } | null = null;
let building: Promise<MetadataRoute.Sitemap> | null = null;

async function build(): Promise<MetadataRoute.Sitemap> {
  const groups = await Promise.all([allIndexablePaths(), timePageIndexablePaths(), guideIndexablePaths(), placesIndexablePaths(), blogIndexablePaths()]);
  const all: SitemapPath[] = [...groups.flat(), { path: "/for-hosts", priority: 0.8 }, { path: "/for-hosts/features", priority: 0.7 }, { path: "/private-events", priority: 0.7 }, { path: "/legal", priority: 0.3 }, ...POLICIES.map((p) => ({ path: policyHref(p.slug), priority: 0.3 }))];
  // Google ignores priority/changefreq; lastmod is what it uses, so it's only set where we know it.
  const seen = new Set<string>();
  const out: MetadataRoute.Sitemap = [];
  for (const p of all) {
    const url = abs(p.path);
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ url, priority: p.priority, ...(p.lastModified ? { lastModified: new Date(p.lastModified) } : {}) });
  }
  return out;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (comingSoon()) return ["/", "/contact", "/legal", ...POLICIES.map((p) => policyHref(p.slug))].map((path) => ({ url: abs(path) }));
  const now = Date.now();
  if (cached && now - cached.at < TTL_MS) return cached.entries;
  // One build at a time, even if several crawlers ask at once.
  building ??= build()
    .then((entries) => {
      cached = { at: Date.now(), entries };
      return entries;
    })
    .finally(() => {
      building = null;
    });
  return building;
}
