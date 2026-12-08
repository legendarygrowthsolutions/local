import { GuideStatusInputSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { setGuideStatus } from "@/services/guides";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const u = await requireAdmin();
  const { status } = await body(req, GuideStatusInputSchema);
  return { guide: await setGuideStatus(u, (await params).id, status) };
});
