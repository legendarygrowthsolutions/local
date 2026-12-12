import { requireAdmin, route } from "@/lib/api/handler";
import { discountsView } from "@/services/discount-admin";
/** The platform's own rules and member tags: superadmins only. */
async function scope() {
  return { hostId: null, userId: (await requireAdmin()).id };
}

export const GET = route(async () => discountsView(await scope()));
