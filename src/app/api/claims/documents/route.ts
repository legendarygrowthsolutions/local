import { ClaimDocumentsSchema } from "@/contracts";
import { body, requireUser, route } from "@/lib/api/handler";
import { submitClaimDocuments } from "@/services/claims";

/** Up to 3 documents of 2 MB each, as data URLs. */
const MAX_BYTES = 9 * 1024 * 1024;

export const POST = route(async (req) => {
  const user = await requireUser();
  const claim = await submitClaimDocuments(user, await body(req, ClaimDocumentsSchema, MAX_BYTES));
  return { status: claim.status };
});
