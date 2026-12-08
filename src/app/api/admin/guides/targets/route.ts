import { requireAdmin, route } from "@/lib/api/handler";
import { searchGuideTargets } from "@/services/guides";

/** Item picker: live listings and venues in a city. GET ?city=<cityId>&q=<text> */
export const GET = route(async (req) => {
  await requireAdmin();
  const city = req.nextUrl.searchParams.get("city") ?? "";
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
  return { targets: city ? await searchGuideTargets(city, q) : [] };
});
