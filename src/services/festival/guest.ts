import "server-only";
import { tagLabelsFor } from "./tags";
import { CASH_PURSE, type Booking, type OpsBookingView, type OpsCardSummary, type OpsEntitlementView, type Session } from "@/contracts";
import { repo } from "@/repositories";
import { isSharedWalkIn, todaySession } from "./config";
import { ensureEntitlements, guestBookings } from "./entitlements";
import type { OpsContext } from "./ops-context";

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A guest at this event, as the staff portal shows them: "guests, not bookings".
 *
 * Reached from a scanned booking (`{ bookingId }`) or from an account, e.g. the holder of a tapped
 * card (`{ userId }`). Either way the view aggregates ALL the guest's confirmed / checked-in
 * bookings for the listing: their entitlements (created on demand) with what is left of each, and
 * their cards with the cash balance.
 *
 * - `id` / `code` / `status` describe the scanned booking, whatever its state (a cancelled QR still
 *   resolves, so the gate can say why it's refused); through `{ userId }` it's the guest's oldest
 *   confirmed booking. `bookingIds` lists only the confirmed / checked-in ones.
 * - `entryToday`: an entry entitlement for today's session, preferring one with units left; null
 *   when the guest has no entry today or no session is on today. `validToday` on a dated entitlement
 *   means its day is today's session; on an undated one (pass credits) that a session is on today.
 * - Returns null when the booking isn't for this event, or (`{ userId }`) the account has no
 *   confirmed booking for it.
 * - The shared walk-in account (`isSharedWalkIn`) is never aggregated: a scan shows that one booking
 *   and the cards issued against it; `{ userId }` for it returns null.
 */
export async function guestView(ctx: OpsContext, ref: { bookingId: string } | { userId: string }, now: Date): Promise<OpsBookingView | null> {
  const listingId = ctx.listing.id;
  let scanned: Booking | null = null;
  let userId: string;
  if ("bookingId" in ref) {
    scanned = await repo.bookings.byId(ref.bookingId);
    if (!scanned || scanned.listingId !== listingId) return null;
    userId = scanned.userId;
  } else userId = ref.userId;
  const user = await repo.users.byId(userId);
  if (!user) return null;
  const shared = isSharedWalkIn(user);
  if (shared && !scanned) return null;

  const bookings = await guestBookings(listingId, userId, scanned?.id);
  const primary = scanned ?? bookings[0];
  if (!primary) return null;

  const sessions = await repo.listings.sessions([listingId]);
  const today = todaySession(sessions, now);
  const byId = new Map<string, Session>(sessions.map((s) => [s.id, s]));
  // Dated first, by day; undated (pass credits) last. Plain code-unit comparison: localeCompare would put "~" first.
  const order = (sessionId: string | null) => (sessionId ? byId.get(sessionId)?.startsAt ?? "" : "~");
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const views: OpsEntitlementView[] = [];
  for (const b of bookings)
    for (const e of await ensureEntitlements(b.id))
      views.push({ ...e, remaining: Math.max(0, e.qty - e.used), dayLabel: e.sessionId ? byId.get(e.sessionId)?.label ?? null : null, validToday: e.sessionId ? e.sessionId === today?.id : today !== null });
  views.sort((a, b) => cmp(order(a.sessionId), order(b.sessionId)) || cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id));
  const entries = views.filter((v) => v.kind === "entry");
  const todays = today ? entries.filter((v) => v.sessionId === today.id) : [];

  const bookingIds = bookings.map((b) => b.id);
  const found = [...(shared ? [] : await repo.festival.cards.byUser(userId, listingId)), ...(await repo.festival.cards.byBookings(bookingIds))].filter((c) => c.listingId === listingId);
  const cards = [...new Map(found.map((c) => [c.id, c])).values()].sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.id.localeCompare(b.id));
  const balances = await repo.festival.balances.listByCards(cards.map((c) => c.id));
  const cash = (cardId: string) => balances.find((x) => x.cardId === cardId && x.purse === CASH_PURSE)?.balance ?? 0;
  const cardViews: OpsCardSummary[] = cards.map((c) => ({ id: c.id, uid: c.uid, status: c.status, holderName: c.holderName, cash: cash(c.id) }));

  return {
    id: primary.id,
    code: primary.code,
    bookingIds,
    name: primary.attendee?.name || (shared ? "" : user.name ?? "") || "Guest",
    phone: primary.attendee?.phone || (shared ? "" : user.phone),
    memberTags: await tagLabelsFor(ctx, primary.attendee?.phone || (shared ? "" : user.phone)),
    status: primary.status,
    amountDue: r2(bookings.reduce((s, b) => s + (b.amountDue ?? 0), 0)),
    entryToday: todays.find((v) => v.remaining > 0) ?? todays[0] ?? null,
    entries,
    addons: views.filter((v) => v.kind === "addon"),
    cards: cardViews,
  };
}
