import { OpsIssueCardSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { issueCard } from "@/services/festival/wallet";

export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return issueCard(ctx, await body(req, OpsIssueCardSchema));
});
