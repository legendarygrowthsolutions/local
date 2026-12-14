import { csvResponse, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { assertCan } from "@/services/host-permissions";
import { payoutsCsv } from "@/services/payouts";

export const GET = route(async () => {
  const ctx = await requireHostApi();
  assertCan(ctx, "payouts");
  return csvResponse(await payoutsCsv(ctx.host.id), "payouts.csv");
});
