import { body, requireAdmin, route } from "@/lib/api/handler";
import { adminEditPlace, PlaceEditSchema } from "@/services/places-admin";

/** Photos can arrive as data URLs. */
const MAX_BYTES = 8 * 1024 * 1024;

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const admin = await requireAdmin();
  return { place: await adminEditPlace(admin, (await params).id, await body(req, PlaceEditSchema, MAX_BYTES)) };
});
