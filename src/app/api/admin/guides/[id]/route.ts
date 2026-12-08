import { GuideInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { deleteGuide, saveGuide } from "@/services/guides";

const MAX_BYTES = 8 * 1024 * 1024;

export const PUT = route<{ id: string }>(async (req, { params }) => {
  const u = await requireAdmin();
  return { guide: await saveGuide(u, await body(req, GuideInputSchema, MAX_BYTES), (await params).id) };
});

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  const u = await requireAdmin();
  await deleteGuide(u, (await params).id);
  return { ok: true };
});
