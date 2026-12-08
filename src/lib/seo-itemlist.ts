import { abs } from "@/lib/seo";

/**
 * schema.org ItemList for a listing page: one ListItem per card, pointing at its detail URL.
 * Pass the cards in the order they're shown.
 */
export function itemList(items: { href: string }[], opts: { name?: string; path?: string } = {}) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    ...(opts.name ? { name: opts.name } : {}),
    ...(opts.path ? { url: abs(opts.path) } : {}),
    numberOfItems: items.length,
    itemListElement: items.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: abs(c.href) })),
  };
}
