import { requireHostPage } from "@/lib/host-session";
import { discountsView } from "@/services/discount-admin";
import { DiscountManager } from "@/components/discounts/discount-manager";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Discounts" };

/** The event workspace's discounts: this event's rules and the ones for all events. */
export default async function EventDiscounts({ params }: PageProps<"/host/listings/[id]/discounts">) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/discounts`, { perm: "discounts" });
  const view = await discountsView({ hostId: ctx.host.id, userId: ctx.user.id });
  const scoped = { ...view, rules: view.rules.filter((r) => r.listingId === id || r.listingId === null), listings: view.listings.filter((l) => l.id === id) };
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <DiscountManager view={scoped} api="/api/host/discounts" fixedListingId={id} />
    </div>
  );
}
