import { requireAdminPage } from "@/lib/guards";
import { discountsView } from "@/services/discount-admin";
import { AdminPage } from "@/components/admin/page-bits";
import { DiscountManager } from "@/components/discounts/discount-manager";

export const metadata = { title: "Discounts" };

export default async function AdminDiscountsPage() {
  const admin = await requireAdminPage();
  const view = await discountsView({ hostId: null, userId: admin.id });
  return (
    <AdminPage title="Discounts" sub="Platform-wide discounts on tickets booked online, applied without a code: for everyone, for first-time customers, or for people tagged as members." wide>
      <DiscountManager view={view} api="/api/admin/discounts" />
    </AdminPage>
  );
}
