import { DiscountRuleInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { deleteDiscountRule, saveDiscountRule } from "@/services/discount-admin";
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

export const PUT = route<{ id: string }>(async (req, { params }) => ({ rule: await saveDiscountRule(await scope(), await body(req, DiscountRuleInputSchema), (await params).id) }));

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  await deleteDiscountRule(await scope(), (await params).id);
  return { ok: true };
});
