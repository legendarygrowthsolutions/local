import { requireUser, route } from "@/lib/api/handler";
import { joinPlaySession } from "@/services/play";

export const POST = route<{ id: string }>(async (_req, { params }) => {
  const u = await requireUser();
  const { id } = await params;
  return { session: await joinPlaySession(u.id, id) };
});
