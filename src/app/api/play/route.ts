import { CreatePlaySessionSchema } from "@/contracts";
import { body, requireUser, route } from "@/lib/api/handler";
import { getSessionUser } from "@/lib/session";
import { notFound } from "@/services/errors";
import { createPlaySession, getPlayGroup } from "@/services/play";

/** A group's open games. Public; phone numbers come back only for games the caller is in. */
export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const user = await getSessionUser();
  const g = await getPlayGroup(p.get("city") ?? "", p.get("sport") ?? "", user?.id ?? null);
  if (!g) throw notFound("We don't have that sport in this city yet");
  return { sessions: g.sessions };
});

export const POST = route(async (req) => {
  const u = await requireUser();
  return { session: await createPlaySession(u.id, await body(req, CreatePlaySessionSchema)) };
});
