import { OpsFindGuestSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { findGuest } from "@/services/festival/boxoffice";

/** POST { query }: a booking code or a mobile number → the guest(s) it belongs to. Read-only (POST keeps the number out of URLs and logs). */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  return findGuest(ctx, await body(req, OpsFindGuestSchema));
});
