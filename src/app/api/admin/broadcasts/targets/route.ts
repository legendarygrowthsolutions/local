import { z } from "zod";
import { requireAdmin, route } from "@/lib/api/handler";
import { searchBroadcastTargets } from "@/services/broadcasts";

/** GET /api/admin/broadcasts/targets?type=listing|venue|host&q= — the audience pickers. */
export const GET = route(async (req) => {
  const admin = await requireAdmin();
  const p = req.nextUrl.searchParams;
  const type = z.enum(["listing", "venue", "host"]).parse(p.get("type"));
  return { items: await searchBroadcastTargets(admin, type, p.get("q") ?? "") };
});
