/** Events whose page gets its own look, by `city/slug`. Everything else uses the plain event page. */
const THEMES: Record<string, "kite"> = {
  "nagpur/kite-carnival-2-0": "kite",
};

export const eventTheme = (citySlug: string, slug: string): "kite" | null => THEMES[`${citySlug}/${slug}`] ?? null;
