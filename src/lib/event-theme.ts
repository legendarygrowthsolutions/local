/**
 * Events with their own look: page art and a preloader.
 *
 * Give an event a theme: add its `city/slug` to EVENTS below.
 * Make a new theme:
 *  1. add its id and preloader settings to EVENT_THEMES;
 *  2. add a folder in components/event-themes with its page art (`index.tsx`) and preloader scene (`preloader.tsx`),
 *     and list them in components/event-themes/{art,preloaders}.tsx. TypeScript points at whatever is missing.
 */
export const EVENT_THEMES = {
  kite: {
    /** The preloader sheet's colour, there before its scene has loaded. */
    background: "#8fd0f2",
    /** How long the preloader's ending plays once the page is ready, before the sheet lifts. */
    finaleMs: 1150,
  },
} as const satisfies Record<string, { background: string; finaleMs: number }>;

export type EventThemeId = keyof typeof EVENT_THEMES;
export const EVENT_THEME_IDS = Object.keys(EVENT_THEMES) as EventThemeId[];

const EVENTS: Record<string, EventThemeId> = {
  "nagpur/kite-carnival-2-0": "kite",
};

export function eventTheme(citySlug: string, slug: string): EventThemeId | null {
  const key = `${citySlug}/${slug}`;
  return Object.hasOwn(EVENTS, key) ? EVENTS[key] : null;
}

/** The theme for a page address: only the event's own page (/nagpur/e/slug), not the pages under it. */
export function eventThemeForPath(pathname: string): EventThemeId | null {
  const m = /^\/([^/]+)\/e\/([^/]+)\/?$/.exec(pathname);
  return m ? eventTheme(m[1], m[2]) : null;
}

/** Session cookie: this theme's preloader has played this visit. */
export const eventIntroCookie = (id: EventThemeId) => `tonite_intro_${id}`;
