"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { EventThemeId } from "@/lib/event-theme";

/** loading: the page isn't ready. finale: it is, play the ending. leaving: the sheet is lifting. */
export type PreloaderPhase = "loading" | "finale" | "leaving";
export type PreloaderScene = ComponentType<{ phase: PreloaderPhase }>;

/** Each scene is its own download, fetched only on pages that use it. */
export const EVENT_PRELOADERS: Record<EventThemeId, PreloaderScene> = {
  kite: dynamic(() => import("./kite/preloader")),
};
