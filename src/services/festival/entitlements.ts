import "server-only";
import type { Booking, Entitlement } from "@/contracts";
import { repo } from "@/repositories";
import { passAdmits } from "@/lib/festival/cart";
import { isFestival, isSharedWalkIn } from "./config";
import { ENTITLED } from "./lines";

/**
 * Entitlements: what a confirmed festival booking lets its holder do, one row per thing.
 *
 *   entry line  (qty n, day D)  → entry  entitlement, day D, qty n, source `ticket`
 *   add-on line (qty n, day D)  → addon  entitlement, day D, qty n, source `ticket`
 *   pass line   (qty n)         → entry  entitlement for EVERY day, qty n each, source `pass`
 *                                 + one undated addon entitlement per bundled credit, qty credit.qty × n
 *
 * Rows are created lazily and idempotently rather than at each place a booking gets confirmed
 * (gateway callback, webhook, free bookings, host and counter sales): every reader goes through
 * `ensureEntitlements` first. Ids are derived from the booking line, so two callers creating them
 * at once write the same rows and the second insert is a no-op.
 */

/** Deterministic ids: `ent_<booking>_<line>` (day entry / add-on), `…_<sessionId>` (a pass's day), `…_c_<itemKey>` (a pass credit). */
const entId = (bookingId: string, line: number, suffix?: string) => `ent_${bookingId}_${line}${suffix ? `_${suffix}` : ""}`;

async function wanted(b: Booking): Promise<Entitlement[]> {
  const [tickets, sessions] = await Promise.all([repo.listings.ticketTypes([b.listingId!]), repo.listings.sessions([b.listingId!])]);
  const base = { listingId: b.listingId!, bookingId: b.id, userId: b.userId, used: 0, createdAt: b.createdAt };
  const out: Entitlement[] = [];
  b.items.forEach((it, line) => {
    const t = tickets.find((x) => x.id === it.ticketTypeId);
    if (!t) return;
    if (t.kind === "entry" || t.kind === "addon") {
      const sessionId = it.sessionId ?? t.sessionId;
      // An undated day ticket would admit on any day; the setup never creates one, so don't guess.
      if (!sessionId) return;
      out.push({ ...base, id: entId(b.id, line), kind: t.kind, itemKey: t.itemKey ?? t.id, label: t.name, sessionId, qty: it.qty, source: "ticket" });
    } else if (t.kind === "pass") {
      if (passAdmits(t))
        for (const s of sessions) {
          // Named and keyed like that day's own entry ticket, so stats count pass holders with day visitors.
          const dayEntry = tickets.find((x) => x.kind === "entry" && x.sessionId === s.id);
          out.push({ ...base, id: entId(b.id, line, s.id), kind: "entry", itemKey: dayEntry?.itemKey ?? "entry", label: dayEntry?.name ?? "Entry", sessionId: s.id, qty: it.qty, source: "pass" });
        }
      for (const c of t.includes?.credits ?? [])
        out.push({ ...base, id: entId(b.id, line, `c_${c.itemKey}`), kind: "addon", itemKey: c.itemKey, label: c.label, sessionId: null, qty: c.qty * it.qty, source: "pass" });
    }
  });
  return out;
}

/**
 * Make sure a booking's entitlement rows exist and return them (oldest first).
 *
 * Does nothing (returns what exists, usually none) unless the booking is for a festival listing and
 * is confirmed or checked in. Idempotent and safe to call repeatedly and concurrently: existing rows
 * are never touched (their `used` counts stay), missing ones are inserted with "insert unless it
 * exists". A day added to the event later gives pass holders that day's entry on the next call.
 */
export async function ensureEntitlements(bookingId: string): Promise<Entitlement[]> {
  const b = await repo.bookings.byId(bookingId);
  if (!b?.listingId) return [];
  const existing = await repo.festival.entitlements.byBooking(bookingId);
  if (!ENTITLED.includes(b.status)) return existing;
  const listing = await repo.listings.byId(b.listingId);
  if (!listing || !isFestival(listing)) return existing;
  const have = new Set(existing.map((e) => e.id));
  const missing = (await wanted(b)).filter((e) => !have.has(e.id));
  // The usual case (every scan after the first): nothing to write.
  if (!missing.length) return existing;
  await repo.transaction(async () => {
    for (const e of missing) await repo.festival.entitlements.insertIfMissing(e);
  });
  return repo.festival.entitlements.byBooking(bookingId);
}

/**
 * Everything a guest holds for an event: the entitlements of all their confirmed / checked-in
 * bookings for the listing (each booking is `ensureEntitlements`-ed first), oldest first.
 *
 * The shared walk-in account (`isSharedWalkIn`) is many people, so for it only `opts.bookingId`'s
 * entitlements are returned (none without one).
 */
export async function guestEntitlements(listingId: string, userId: string, opts: { bookingId?: string } = {}): Promise<Entitlement[]> {
  const bookings = await guestBookings(listingId, userId, opts.bookingId);
  const out: Entitlement[] = [];
  for (const b of bookings) out.push(...(await ensureEntitlements(b.id)));
  return out;
}

/** The guest's confirmed / checked-in bookings for the event, oldest first (just `bookingId`'s for the shared walk-in account). */
export async function guestBookings(listingId: string, userId: string, bookingId?: string): Promise<Booking[]> {
  const user = await repo.users.byId(userId);
  if (!user) return [];
  const mine = (await repo.bookings.listByUser(userId))
    .filter((b) => b.listingId === listingId && ENTITLED.includes(b.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return isSharedWalkIn(user) ? mine.filter((b) => b.id === bookingId) : mine;
}

export interface RevokeResult {
  /** Untouched entitlements that were deleted. */
  removed: Entitlement[];
  /** Entitlements already used (admitted, used, or loaded onto a card): kept, with `qty` cut down to `used`. */
  used: Entitlement[];
}

/**
 * Take back what a cancelled / refunded booking entitled its holder to. Only what hasn't been used:
 * rows with `used = 0` are deleted; a partly-used row keeps its used units (`qty` becomes `used`).
 * Returns both lists so the caller can refuse or adjust a refund when something was already used.
 * Credits already loaded onto a card count as used here; taking them off the card is the caller's job.
 *
 * Call it AFTER the booking has left confirmed / checked_in: while it is still confirmed the next
 * `ensureEntitlements` would put the rows back.
 */
export async function revokeEntitlements(bookingId: string): Promise<RevokeResult> {
  return repo.transaction(async () => {
    const before = await repo.festival.entitlements.byBooking(bookingId);
    await repo.festival.entitlements.revoke(bookingId);
    const after = await repo.festival.entitlements.byBooking(bookingId);
    const kept = new Set(after.map((e) => e.id));
    return { removed: before.filter((e) => !kept.has(e.id)), used: after };
  });
}
