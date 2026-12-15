import { notFound, redirect } from "next/navigation";
import { requireHostPage } from "@/lib/host-session";
import { abs } from "@/lib/seo";
import { repo } from "@/repositories";
import { ServiceError } from "@/services/errors";
import { getFestivalSetup } from "@/services/festival/setup";
import { knownTags } from "@/services/festival/tags";
import { isPublic } from "@/services/visibility";
import { FestivalSetupScreen } from "@/components/host/festival/festival-setup";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Event tools" };

/** Event tools for one listing: days and prices, passes, entry and tap cards, booths and menus, staff. */
export default async function FestivalSetupPage({ params }: { params: Promise<{ id: string }> }) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/festival`);
  const setup = await getFestivalSetup(ctx, id).catch((e) => {
    if (e instanceof ServiceError && e.status === 404) notFound();
    // A manager who wasn't given this listing.
    if (e instanceof ServiceError && e.status === 403) redirect("/host?denied=1");
    throw e;
  });
  // Not part of `FestivalSetup`: the public "check my balance" page's address and the organiser's member tags (pass tag suggestions).
  const [listing, cities, memberTags] = await Promise.all([repo.listings.byId(id), repo.cities.list(), knownTags(ctx.host.id)]);
  const city = cities.find((c) => c.id === listing?.cityId)?.slug;
  const walletUrl = listing && city ? abs(`/${city}/e/${listing.slug}/wallet`) : null;
  // The page only opens for a live, public event (a draft or private one answers 404).
  const walletPublic = await isPublic(listing);
  return <FestivalSetupScreen initial={setup} adminView={!!ctx.adminView} walletUrl={walletUrl} walletPublic={walletPublic} memberTags={memberTags} />;
}
