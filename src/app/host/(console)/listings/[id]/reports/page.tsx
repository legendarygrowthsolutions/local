import { Suspense } from "react";
import { requireHostPage } from "@/lib/host-session";
import { HostReports } from "@/components/host/host-reports";

export const metadata = { title: "Reports" };

/** The event workspace's reports: this event only. */
export default async function EventReports({ params }: PageProps<"/host/listings/[id]/reports">) {
  const { id } = await params;
  const ctx = await requireHostPage(`/host/listings/${id}/reports`, { perm: "reports" });
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <Suspense>
        <HostReports money={ctx.perms.has("money")} fixedTarget={id} />
      </Suspense>
    </div>
  );
}
