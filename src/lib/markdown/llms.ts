import "server-only";
import { getCategories, getCities } from "@/services/catalog";
import { cityPageCounts, MIN_INDEXABLE } from "@/services/discover";
import { SITE_NAME } from "@/lib/utils";
import { absUrl, esc } from "./format";

/** How long a built llms.txt is reused in this process. */
const TTL_MS = 60 * 60 * 1000;
let cached: { at: number; body: string } | null = null;

/**
 * /llms.txt (https://llmstxt.org): what the site is, then every indexable city / category /
 * subcategory page (same MIN_INDEXABLE bar as the sitemap), the public feeds and how to get markdown.
 */
export async function buildLlmsTxt(now = new Date(), { fresh = false } = {}): Promise<string> {
  if (!fresh && cached && now.getTime() - cached.at < TTL_MS) return cached.body;

  const [cities, cats] = await Promise.all([getCities(), getCategories()]);
  const top = cats.filter((c) => c.parentId === null).sort((a, b) => a.sort - b.sort);
  const out: string[] = [
    `# ${SITE_NAME}`,
    "",
    "> Events, shows, workshops, meetups, activities and sports courts in Indian cities, with dates, prices, venues and online booking.",
    "",
    `${SITE_NAME} lists what's on in each city: ticketed and free events (music, comedy, theatre, festivals, open mics), workshops and classes, meetups, exhibitions, competitions, days out, and sports courts and turfs bookable by the slot. Every listing shows its dates, venue, area, price and host, and links to a booking page. Prices are in Indian rupees (INR) and times are India Standard Time (UTC+05:30).`,
    "",
    "## Markdown versions",
    "",
    "Every public page (city, category, event, venue and host pages) has a clean markdown version at the same URL. Request it with `Accept: text/markdown`, or add `.md` to the path (for example `" +
      absUrl(cities[0] ? `/${cities[0].slug}.md` : "/index.md") +
      "`) or `?format=md`.",
  ];

  for (const c of cities.filter((x) => x.active)) {
    const { counts } = await cityPageCounts(c, now);
    const n = (path: string) => counts.get(path) ?? 0;
    out.push("", `## ${esc(c.name)}`, "", `- [Things to do in ${esc(c.name)}](${absUrl(`/${c.slug}`)}): ${esc(c.tagline) || `${n(`/${c.slug}`)} listings`}`);
    for (const cat of top) {
      const catPath = `/${c.slug}/${cat.slug}`;
      if (n(catPath) < MIN_INDEXABLE) continue;
      out.push(`- [${esc(cat.name)} in ${esc(c.name)}](${absUrl(catPath)}): ${n(catPath)} listings${cat.blurb ? `. ${esc(cat.blurb)}` : ""}`);
      for (const sub of cats.filter((x) => x.parentId === cat.id).sort((a, b) => a.sort - b.sort)) {
        const subPath = `${catPath}/${sub.slug}`;
        if (n(subPath) >= MIN_INDEXABLE) out.push(`  - [${esc(sub.name)} in ${esc(c.name)}](${absUrl(subPath)}): ${n(subPath)} listings`);
      }
    }
  }

  out.push(
    "",
    "## Feeds",
    "",
    `- [Public events feed (JSON)](${absUrl("/api/public/events")}): upcoming events with title, URL, start/end, venue, area, price, category, image and host. Query: \`city\`, \`from\`/\`to\` (YYYY-MM-DD), \`category\`, \`limit\`, \`page\`. CORS-enabled.`,
    `- [Events calendar (iCal)](${absUrl("/api/public/events.ics")}): the same events as an .ics feed; takes the same query parameters.`,
    "",
    "## Optional",
    "",
    `- [Host with us](${absUrl("/for-hosts")}): for organisers and venues who want to list on ${SITE_NAME}`,
    `- [Features for hosts](${absUrl("/for-hosts/features")}): every ticketing, court booking, check-in, festival, payout and reporting feature`,
    `- [Sitemap](${absUrl("/sitemap.xml")})`,
    "",
  );

  const body = out.join("\n");
  cached = { at: now.getTime(), body };
  return body;
}
