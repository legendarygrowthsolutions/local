import { OpsPortal } from "@/components/ops/portal";
import { OpsAdminBar } from "@/components/ops/admin-bar";
import { OpsConsoleBar } from "@/components/ops/console-bar";
import { requireOpsPage } from "@/lib/ops-session";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

/** `/ops/[listingId]`: the staff portal for one event. Signed-out people go to login and come back here. */
export default async function OpsEventPage({ params }: { params: Promise<{ listingId: string }> }) {
  const listingId = await realId((await params).listingId, ["listings"]);
  const ctx = await requireOpsPage(listingId, `/ops/${urlId(listingId)}`);
  return (
    <>
      {ctx.adminView && <OpsAdminBar listingId={listingId} title={ctx.listing.title} asStaff={ctx.asStaff ? (ctx.staff?.name ?? "a staff member") : null} />}
      {ctx.isManager && !ctx.adminView && <OpsConsoleBar listingId={listingId} title={ctx.listing.title} />}
      <OpsPortal listingId={listingId} />
    </>
  );
}
