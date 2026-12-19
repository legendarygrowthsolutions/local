import type { Metadata } from "next";
import { cookies } from "next/headers";
import { requireHostPage } from "@/lib/host-session";
import { repo } from "@/repositories";
import { hostTargets } from "@/services/host";
import { HostShell } from "@/components/host/host-shell";
import { HOST_NAV_COOKIE } from "@/lib/host-nav";

export const metadata: Metadata = { title: { default: "Host console", template: "%s · Host console | tonite" }, robots: { index: false } };

export default async function HostConsoleLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireHostPage("/host");
  const [{ venues }, city, jar] = await Promise.all([hostTargets(ctx), repo.cities.byId(ctx.host.cityId), cookies()]);
  return (
    <HostShell
      host={{ id: ctx.host.id, slug: ctx.host.slug, brandName: ctx.host.brandName, type: ctx.host.type, kycStatus: ctx.host.kycStatus, mode: ctx.host.mode }}
      role={ctx.member.role}
      roleName={ctx.roleName}
      perms={[...ctx.perms]}
      scoped={ctx.scope !== null}
      hasVenues={venues.length > 0 || ctx.host.type === "venue"}
      memberships={ctx.memberships.map((m) => ({ id: m.host.id, brandName: m.host.brandName, role: m.member.role }))}
      userName={ctx.user.name ?? ctx.user.phone}
      citySlug={city?.slug ?? "nagpur"}
      adminView={!!ctx.adminView}
      navCollapsed={jar.get(HOST_NAV_COOKIE)?.value === "1"}
    >
      {/* Masked in session analytics (components/analytics/clarity.tsx): this area shows personal data. */}
      <div data-clarity-mask="true" className="contents">
        {children}
      </div>
    </HostShell>
  );
}
