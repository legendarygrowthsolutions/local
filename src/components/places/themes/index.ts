import type { PlaceType } from "@/lib/places";
import { cultureThemes } from "./culture";
import { defaultTheme } from "./default";
import { eatDrinkThemes } from "./eat-drink";
import { outdoorsActiveThemes } from "./outdoors-active";
import { stayThemes } from "./stay";
import type { PlaceTypeTheme } from "./types";

export type { PlaceTypeTheme, TypeThemeProps } from "./types";

const THEMES: Partial<Record<PlaceType, PlaceTypeTheme>> = { ...eatDrinkThemes, ...cultureThemes, ...outdoorsActiveThemes, ...stayThemes };

/** The look of a type's list page (default when the type has none). */
export const placeTypeTheme = (type: PlaceType): PlaceTypeTheme => THEMES[type] ?? defaultTheme;
