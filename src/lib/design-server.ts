import "server-only";
import { headers } from "next/headers";
import { DEFAULT_DESIGN, DESIGN_HEADER, isDesign, type Design } from "./design";

/** The design this request renders in (set by src/proxy.ts; see lib/design.ts). */
export async function getDesign(): Promise<Design> {
  const value = (await headers()).get(DESIGN_HEADER);
  return isDesign(value) ? value : DEFAULT_DESIGN;
}
