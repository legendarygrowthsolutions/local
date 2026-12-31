import { z } from "zod";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { setWhatsappConfirmations } from "@/services/listing-whatsapp";

const Schema = z.object({ on: z.boolean() });

export const POST = route<{ id: string }>(async (req, { params }) => {
  const admin = await requireAdmin();
  const { on } = await body(req, Schema);
  await setWhatsappConfirmations(admin, (await params).id, on);
  return { ok: true };
});
