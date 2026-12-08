import { requireUser, route } from "@/lib/api/handler";
import { suggestClaimableBrand } from "@/services/claims";

/** Host apply form: is there an unclaimed brand with this name in this city? */
export const GET = route(async (req) => {
  await requireUser();
  const sp = req.nextUrl.searchParams;
  const name = (sp.get("name") ?? "").slice(0, 80);
  const cityId = (sp.get("cityId") ?? "").slice(0, 80);
  if (name.trim().length < 3 || !cityId) return { match: null };
  return { match: await suggestClaimableBrand(name, cityId) };
});
