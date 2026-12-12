import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { opsState } from "@/services/festival/state";

export const GET = route<{ listingId: string }>(async (_req, { params }) => opsState(await requireOpsApi((await params).listingId), new Date()));
