/**
 * The home page spotlight: one event given a big section right under the hero, with its own headline and highlights.
 * Prices, dates, venue and poster come from the live listing, and the section disappears on its own once the event is
 * over (or isn't public), so this never goes stale. Set to null to show no spotlight.
 */
export interface HomeSpotlight {
  /** City whose home page shows it. */
  citySlug: string;
  /** The listing's slug in that city. */
  slug: string;
  /** Big line above the title. */
  eyebrow: string;
  /** One line under the title. */
  tagline: string;
  /** Short chips: what's on. */
  highlights: string[];
}

export const HOME_SPOTLIGHT: HomeSpotlight | null = {
  citySlug: "nagpur",
  slug: "decfy-2026",
  eyebrow: "The biggest celebration in Nagpur this December",
  tagline: "Halff Time turns five. Four days of racing, music, movies and food under one sky. Don't hear about it on Monday.",
  highlights: ["Go-karting with a DJ on the track", "Paintball & PlayStation battles", "4 nights of live DJs", "Movies under the stars", "Craft beer & wine festival", "Food stalls & barbecue"],
};
