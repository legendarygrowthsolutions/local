import { BrandMergeSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { mergeBrands } from "@/services/places-admin";

export const POST = route(async (req) => {
  await requireAdmin();
  const { from, into } = await body(req, BrandMergeSchema);
  return mergeBrands(from, into);
});
