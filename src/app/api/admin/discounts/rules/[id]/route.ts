import { DiscountRuleInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { deleteDiscountRule, saveDiscountRule } from "@/services/discount-admin";
/** The platform's own rules and member tags: superadmins only. */
async function scope() {
  return { hostId: null, userId: (await requireAdmin()).id };
}

export const PUT = route<{ id: string }>(async (req, { params }) => ({ rule: await saveDiscountRule(await scope(), await body(req, DiscountRuleInputSchema), (await params).id) }));

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  await deleteDiscountRule(await scope(), (await params).id);
  return { ok: true };
});
