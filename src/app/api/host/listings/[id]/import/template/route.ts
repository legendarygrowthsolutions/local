import { csvResponse, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { importTemplate } from "@/services/booking-import";

/** GET → the empty bookings sheet for this event: a column per ticket (per day for a multi-day event). */
export const GET = route<{ id: string }>(async (_req, { params }) => {
  const { id } = await params;
  const t = await importTemplate(await requireHostApi(), id);
  return csvResponse(t.csv, t.filename);
});
