import { DiscountRuleInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { saveDiscountRule } from "@/services/discount-admin";
import { requireHostApi } from "@/lib/host-session";
import { assertOperate } from "@/services/host";
import { assertCan } from "@/services/host-permissions";

/** Discounts cost the organiser money and member lists hold phone numbers: owners only. */
async function scope() {
  const ctx = await requireHostApi();
  assertOperate(ctx);
  assertCan(ctx, "discounts");
  return { hostId: ctx.host.id, userId: ctx.user.id };
}

export const POST = route(async (req) => ({ rule: await saveDiscountRule(await scope(), await body(req, DiscountRuleInputSchema)) }));
