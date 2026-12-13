/**
 * Categories shown as part of the Events page instead of as sections of their own.
 *
 * Nothing changes in the data: a meetup is still filed under Meetups by its host, and /<city>/meetups
 * still works. What changes is how the site presents them: the header has one "Events" link, the
 * Events page lists them along with gigs and shows, and each gets a chip there next to Comedy, Music
 * and the rest. To give one its own section again, take it out of this list and add it back to the
 * header links in src/components/layout/site-header.tsx.
 */
export const EVENTS_SLUG = "events";
export const SHOWN_UNDER_EVENTS: readonly string[] = ["meetups", "activities"];

export const shownUnderEvents = (categorySlug: string) => SHOWN_UNDER_EVENTS.includes(categorySlug);

/** Whether a listing filed under `listingCategory` belongs on the page for `pageCategory`. */
export function onCategoryPage(listingCategory: string, pageCategory: string) {
  return listingCategory === pageCategory || (pageCategory === EVENTS_SLUG && shownUnderEvents(listingCategory));
}
