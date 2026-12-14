import { requireHostPage } from "@/lib/host-session";
import { discountsView } from "@/services/discount-admin";
import { PageHead } from "@/components/host/host-shell";
import { DiscountManager } from "@/components/discounts/discount-manager";

export const metadata = { title: "Discounts" };

export default async function DiscountsPage() {
  const ctx = await requireHostPage("/host/discounts", { perm: "discounts" });
  const view = await discountsView({ hostId: ctx.host.id, userId: ctx.user.id });
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <PageHead title="Discounts" sub="Money off without a code: at your food stalls when a card is tapped, and on tickets booked online. For everyone, or for people you tag as members." />
      <DiscountManager view={view} api="/api/host/discounts" />
    </div>
  );
}
