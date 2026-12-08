import { PlaceMoveSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { movePlace } from "@/services/places-admin";

export const POST = route<{ id: string }>(async (req, { params }) => {
  await requireAdmin();
  const { brand } = await body(req, PlaceMoveSchema);
  return { place: await movePlace((await params).id, brand) };
});
