import { PlaceRow } from "../place-ui";
import type { PlaceTypeTheme } from "./types";

/** The plain look: title and A–Z rows. Used for any type without its own theme. */
export const defaultTheme: PlaceTypeTheme = {
  Hero: ({ title }) => <h1 className="font-display text-2xl font-medium md:text-4xl">{title}</h1>,
  Card: ({ view, citySlug }) => <PlaceRow citySlug={citySlug} place={view.place} typeLabel={view.type.label} areaName={view.area?.name} />,
  listClassName: "grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-x-5",
};
