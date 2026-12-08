import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { hostEditPlace, HostPlaceEditSchema } from "@/services/places-admin";

/** Photos can arrive as data URLs. */
const MAX_BYTES = 8 * 1024 * 1024;

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const ctx = await requireHostApi();
  return { place: await hostEditPlace(ctx, (await params).id, await body(req, HostPlaceEditSchema, MAX_BYTES)) };
});
