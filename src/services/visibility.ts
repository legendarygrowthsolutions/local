import "server-only";
import { repo } from "@/repositories";
import type { Host, Listing } from "@/contracts";

/** A listing or venue is public (viewable and bookable) only when it's live, public, its host is approved and its city is live. Venues carry no visibility and count as public. */
export async function isPublic(item: { status: string; hostId: string; cityId: string; visibility?: string } | null | undefined): Promise<boolean> {
  if (!item || item.status !== "live" || (item.visibility ?? "public") !== "public") return false;
  const [host, city] = await Promise.all([repo.hosts.byId(item.hostId), repo.cities.byId(item.cityId)]);
  return host?.status === "approved" && !!city?.active;
}

/** Private, unlisted listings are bookable only by their share token, once live and the host is approved or an organiser still pending upgrade. */
import { canOperate } from "./organiser";

export function isBookableByLink(l: Listing, host: Host, token: string | null | undefined): boolean {
  if (l.status !== "live" || l.visibility !== "private" || !token || !l.shareToken || token !== l.shareToken) return false;
  return canOperate(host);
}
