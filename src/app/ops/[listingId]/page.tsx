import { OpsPortal } from "@/components/ops/portal";
import { OpsAdminBar } from "@/components/ops/admin-bar";
import { requireOpsPage } from "@/lib/ops-session";

/** `/ops/[listingId]`: the staff portal for one event. Signed-out people go to login and come back here. */
export default async function OpsEventPage({ params }: { params: Promise<{ listingId: string }> }) {
  const { listingId } = await params;
  const ctx = await requireOpsPage(listingId, `/ops/${listingId}`);
  return (
    <>
      {ctx.adminView && <OpsAdminBar listingId={listingId} title={ctx.listing.title} asStaff={ctx.asStaff ? (ctx.staff?.name ?? "a staff member") : null} />}
      <OpsPortal listingId={listingId} />
    </>
  );
}
