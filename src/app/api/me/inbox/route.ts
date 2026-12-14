import { requireUser, route } from "@/lib/api/handler";
import { listInbox } from "@/services/inbox";

/** GET /api/me/inbox?before=<createdAt> — newest first, 30 a page, with the unread count. */
export const GET = route(async (req) => {
  const u = await requireUser();
  const before = req.nextUrl.searchParams.get("before")?.slice(0, 40) || undefined;
  return listInbox(u.id, before);
});
