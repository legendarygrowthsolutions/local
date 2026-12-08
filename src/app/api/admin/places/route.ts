import { PlaceAdminQuerySchema } from "@/contracts";
import { requireAdmin, route } from "@/lib/api/handler";
import { adminPlaces } from "@/services/places-admin";

export const GET = route(async (req) => {
  await requireAdmin();
  return adminPlaces(PlaceAdminQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams)));
});
