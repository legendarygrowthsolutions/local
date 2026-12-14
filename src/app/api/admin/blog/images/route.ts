import { z } from "zod";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { storeImage } from "@/services/media";

const MAX_BYTES = 2 * 1024 * 1024;
const Schema = z.object({ image: z.string().max(1_000_000) });

/** Upload an image for use inside a post body; returns its `/media/<id>` URL for `<Figure src="…" />`. */
export const POST = route(async (req) => {
  const u = await requireAdmin();
  const { image } = await body(req, Schema, MAX_BYTES);
  return { url: await storeImage(u.id, image) };
});
