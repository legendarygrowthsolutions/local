import { route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { hostFestivalAudit, hostFestivalAuditOptions } from "@/services/festival/stats";

/**
 * GET ?day=&kind=&boothId=&operatorId=&q=&limit=&offset= → `{ rows, money }`, newest first.
 * With `options=1` the booth and operator choices for the filters come back too.
 */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const { listingId } = await params;
  const p = req.nextUrl.searchParams;
  const ctx = await requireHostApi();
  const num = (k: string, fallback: number) => (/^\d{1,6}$/.test(p.get(k) ?? "") ? Number(p.get(k)) : fallback);
  const result = await hostFestivalAudit(ctx, listingId, {
    day: p.get("day"),
    kind: p.get("kind")?.slice(0, 40),
    boothId: p.get("boothId")?.slice(0, 60),
    operatorId: p.get("operatorId")?.slice(0, 60),
    q: p.get("q")?.slice(0, 64),
    limit: Math.min(num("limit", 50), 200),
    offset: num("offset", 0),
  });
  return p.get("options") ? { ...result, options: await hostFestivalAuditOptions(ctx, listingId) } : result;
});
