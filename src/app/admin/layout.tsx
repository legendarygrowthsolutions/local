import type { Metadata } from "next";
import { SITE_NAME } from "@/lib/utils";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { adminBadges } from "@/services/admin";
import { AdminShell } from "@/components/admin/admin-shell";

export const metadata: Metadata = { title: { default: "Superadmin", template: `%s · Superadmin | ${SITE_NAME}` }, robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/host/login?next=/admin");
  if (user.role !== "admin") redirect("/");
  return (
    <AdminShell badges={await adminBadges()} userName={user.name ?? user.phone}>
      {/* Masked in session analytics (components/analytics/clarity.tsx): this area shows personal data. */}
      <div data-clarity-mask="true" className="contents">
        {children}
      </div>
    </AdminShell>
  );
}
