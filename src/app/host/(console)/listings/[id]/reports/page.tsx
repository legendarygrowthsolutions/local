import { Suspense } from "react";
import { requireHostPage } from "@/lib/host-session";
import { HostReports } from "@/components/host/host-reports";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Reports" };

/** The event workspace's reports: this event only. */
export default async function EventReports({ params }: PageProps<"/host/listings/[id]/reports">) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/reports`, { perm: "reports" });
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <Suspense>
        <HostReports money={ctx.perms.has("money")} fixedTarget={id} />
      </Suspense>
    </div>
  );
}
