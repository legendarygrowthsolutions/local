import { OpsAdmitSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { admit } from "@/services/festival/gate";

export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return admit(ctx, await body(req, OpsAdmitSchema));
});
