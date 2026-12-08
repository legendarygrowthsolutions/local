import { requireAdmin, route } from "@/lib/api/handler";
import { searchBrands } from "@/services/places-admin";

/** Brand picker for move / merge. */
export const GET = route(async (req) => {
  await requireAdmin();
  return { items: await searchBrands((req.nextUrl.searchParams.get("q") ?? "").slice(0, 80)) };
});
