import { z } from "zod";
import { body, requireUser, route } from "@/lib/api/handler";
import { markInboxRead } from "@/services/inbox";

/** POST /api/me/inbox/read — `{ ids: [...] }` marks those read, `{ all: true }` marks everything read. */
export const POST = route(async (req) => {
  const u = await requireUser();
  const input = await body(req, z.union([z.object({ ids: z.array(z.string().min(1).max(60)).min(1).max(200) }), z.object({ all: z.literal(true) })]));
  return markInboxRead(u.id, "ids" in input ? input.ids : null);
});
