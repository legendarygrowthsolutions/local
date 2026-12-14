"use client";

import { usePathname } from "next/navigation";
import { stripDesignPrefix } from "./design";

/**
 * The page's path without the /v2 design-preview prefix. Use it instead of usePathname() for
 * active-link checks, so "/v2/nagpur/events" still counts as "/nagpur/events".
 */
export function usePagePath(): string {
  const path = usePathname() ?? "/";
  return stripDesignPrefix(path) ?? path;
}
