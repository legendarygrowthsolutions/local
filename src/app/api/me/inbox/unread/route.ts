import { getSessionUser } from "@/lib/session";
import { route } from "@/lib/api/handler";
import { unreadCount } from "@/services/inbox";

/** GET /api/me/inbox/unread — polled by the bell. Signed-out visitors get 0 rather than a 401. */
export const GET = route(async () => {
  const u = await getSessionUser();
  return { unread: u ? await unreadCount(u.id) : 0 };
});
