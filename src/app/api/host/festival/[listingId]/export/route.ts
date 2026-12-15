import { csvResponse, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { badRequest } from "@/services/errors";
import { FESTIVAL_EXPORTS, hostFestivalExport, parseDay, type FestivalExport } from "@/services/festival/stats";

/** GET ?what=ledger|admissions|sales|handover&day= → a CSV download. Ledger and handover are owner-only. */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const { listingId } = await params;
  const p = req.nextUrl.searchParams;
  const what = p.get("what") as FestivalExport;
  if (!FESTIVAL_EXPORTS.includes(what)) throw badRequest("Choose what to export: ledger, admissions, sales, handover or food");
  const day = parseDay(p.get("day"));
  const csv = await hostFestivalExport(await requireHostApi(), listingId, what, { day });
  return csvResponse(csv, `festival-${what}-${day ?? "all-days"}.csv`);
});
