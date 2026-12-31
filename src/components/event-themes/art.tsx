"use client";

import dynamic from "next/dynamic";
import type { ComponentType, ReactNode } from "react";
import type { EventThemeId } from "@/lib/event-theme";

/**
 * Where a theme can draw on the event page. A theme returns null for the ones it doesn't use.
 * Decorative pieces must be aria-hidden and let taps through.
 */
export type ArtSlot =
  | "backdrop" // behind the top of the page
  | "hero" // over the poster
  | "content" // wraps the sections, to style headings and ticket rows; must render its children
  | "button" // inside the desktop Book button
  | "aside" // under the desktop booking card
  | "phoneEnd"; // after the last section on phones
export type EventArtProps = { slot: ArtSlot; children?: ReactNode };

/** Loaded from the browser side with next/dynamic, so an event page only downloads its own theme. */
const ART: Record<EventThemeId, ComponentType<EventArtProps>> = {
  kite: dynamic(() => import("./kite")),
};

/** One slot of the event's theme; just the children when the event has none. */
export function EventArt({ theme, slot, children }: EventArtProps & { theme: EventThemeId | null }) {
  if (!theme) return children;
  const Art = ART[theme];
  return <Art slot={slot}>{children}</Art>;
}
