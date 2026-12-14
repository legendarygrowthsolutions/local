import type { ReactNode } from "react";
import type { City } from "@/contracts";
import type { PlaceTypeInfo } from "@/lib/places";
import type { PlaceView } from "@/services/places";

/**
 * A category's look on `/<city>/places/<type>`. The page owns data, filters (area chips), paging,
 * JSON-LD and metadata; a theme only decides how the header, an optional highlights block and each
 * place in the list look. Server components only (no "use client", no hooks); no new data fetching.
 */
export interface TypeThemeProps {
  city: Pick<City, "slug" | "name">;
  type: PlaceTypeInfo;
  /** The area filter in effect, if any. */
  area: { slug: string; name: string } | null;
  /** Every public place of this type in the city (unfiltered), e.g. for stats or facets. */
  all: PlaceView[];
  /** The places matching the area filter (all pages). */
  filtered: PlaceView[];
  /** First page, no area filter: the place for a fuller intro / highlights. */
  isLanding: boolean;
}

export interface PlaceTypeTheme {
  /** The header. Must render exactly one <h1> containing `title`. */
  Hero: (p: TypeThemeProps & { title: string }) => ReactNode;
  /** Optional block between the area chips and the list (shown on the landing view only). */
  Highlights?: (p: TypeThemeProps) => ReactNode;
  /** One place in the list: must render an <li> that links to `placePath(citySlug, view.place.slug)`. */
  Card: (p: { view: PlaceView; citySlug: string; index: number }) => ReactNode;
  /** Classes for the <ul> around the cards (grid). */
  listClassName: string;
}
