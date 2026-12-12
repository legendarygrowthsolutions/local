import { DiscountRuleInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { saveDiscountRule } from "@/services/discount-admin";
/** The platform's own rules and member tags: superadmins only. */
async function scope() {
  return { hostId: null, userId: (await requireAdmin()).id };
}

export const POST = route(async (req) => ({ rule: await saveDiscountRule(await scope(), await body(req, DiscountRuleInputSchema)) }));
