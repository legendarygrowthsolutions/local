import { OpsPortal } from "@/components/ops/portal";
import { requireOpsPage } from "@/lib/ops-session";

/** `/ops/[listingId]`: the staff portal for one event. Signed-out people go to login and come back here. */
export default async function OpsEventPage({ params }: { params: Promise<{ listingId: string }> }) {
  const { listingId } = await params;
  await requireOpsPage(listingId, `/ops/${listingId}`);
  return <OpsPortal listingId={listingId} />;
}
