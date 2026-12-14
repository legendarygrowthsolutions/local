import { route } from "@/lib/api/handler";
import { requireOpsApi } from "@/lib/ops-session";
import { eventTransactions } from "@/services/festival/bills";

/** The event's card transactions with totals, for counters that add balance: `?day=&q=&kind=&page=`. */
export const GET = route<{ listingId: string }>(async (req, { params }) => {
  const ctx = await requireOpsApi((await params).listingId);
  const q = req.nextUrl.searchParams;
  return eventTransactions(ctx, { day: q.get("day"), q: q.get("q"), kind: q.get("kind"), page: Number(q.get("page")) || undefined });
});
