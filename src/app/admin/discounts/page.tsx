import { requireAdminPage } from "@/lib/guards";
import { discountsView } from "@/services/discount-admin";
import { AdminPage } from "@/components/admin/page-bits";
import { DiscountManager } from "@/components/discounts/discount-manager";

export const metadata = { title: "Discounts" };

export default async function AdminDiscountsPage() {
  const admin = await requireAdminPage();
  const view = await discountsView({ hostId: null, userId: admin.id });
  return (
    <AdminPage title="Discounts" sub="Platform-wide price cuts that apply on their own, with no code: for everyone, first-time customers, or tagged members. Codes guests type at checkout live in Coupons." wide>
      <DiscountManager view={view} api="/api/admin/discounts" />
    </AdminPage>
  );
}
