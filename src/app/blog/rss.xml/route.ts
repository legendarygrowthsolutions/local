import { blogFeed } from "@/services/blog";
import { abs } from "@/lib/seo";
import { SITE_NAME } from "@/lib/utils";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** RSS 2.0 feed of the newest live posts. */
export async function GET() {
  const posts = await blogFeed();
  const items = posts
    .map(
      (p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${esc(abs(p.href))}</link>
      <guid isPermaLink="true">${esc(abs(p.href))}</guid>
      <description>${esc(p.excerpt)}</description>
      <pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>
      <dc:creator>${esc(p.author.name)}</dc:creator>
${p.category ? `      <category>${esc(p.category.name)}</category>\n` : ""}${p.tags.map((t) => `      <category>${esc(t.name)}</category>\n`).join("")}    </item>`,
    )
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${esc(`${SITE_NAME} blog`)}</title>
    <link>${esc(abs("/blog"))}</link>
    <atom:link href="${esc(abs("/blog/rss.xml"))}" rel="self" type="application/rss+xml" />
    <description>${esc(`Stories, guides and news from ${SITE_NAME}`)}</description>
    <language>en-IN</language>
${posts[0] ? `    <lastBuildDate>${new Date(posts[0].publishedAt).toUTCString()}</lastBuildDate>\n` : ""}${items}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=600" } });
}
