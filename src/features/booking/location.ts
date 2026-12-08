/** Location line for a listing. Private listings have no area, venue name or address, so every part is optional. */
export function locationLine(venueName: string | null | undefined, areaName: string | null | undefined, address: string | null | undefined): string {
  const parts = [venueName, areaName, address].filter((p): p is string => typeof p === "string" && p.trim().length > 0);
  return parts.length > 0 ? parts.join(", ") : "Venue to be shared";
}
