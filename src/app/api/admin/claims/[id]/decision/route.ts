import { ClaimDecisionSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { decideClaim } from "@/services/claims";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { decision, note } = await body(req, ClaimDecisionSchema);
  const claim = await decideClaim(admin, (await params).id, decision, note);
  return { claim: { id: claim.id, status: claim.status } };
});
