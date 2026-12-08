import { PlaceBulkSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { bulkPlaces } from "@/services/places-admin";

export const POST = route(async (req) => {
  await requireAdmin();
  return bulkPlaces(await body(req, PlaceBulkSchema));
});
