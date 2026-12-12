import { route } from "@/lib/api/handler";
import { discountsView } from "@/services/discount-admin";
import { requireHostApi } from "@/lib/host-session";
import { assertOperate, assertOwner } from "@/services/host";

/** Discounts cost the organiser money and member lists hold phone numbers: owners only. */
async function scope() {
  const ctx = await requireHostApi();
  assertOperate(ctx);
  assertOwner(ctx);
  return { hostId: ctx.host.id, userId: ctx.user.id };
}

export const GET = route(async () => discountsView(await scope()));
