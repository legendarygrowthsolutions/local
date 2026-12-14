import "server-only";
import { ENTRY_ITEM_KEY, type Booking, type Entitlement } from "@/contracts";
import { repo } from "@/repositories";
import { newId } from "@/lib/crypto";
import { passAdmits } from "@/lib/festival/cart";
import { phoneKey, tagKey, tagLabel } from "@/lib/discounts/engine";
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
      // An entry ticket without an item key is admission all the same: keyed "entry" like a pass's day entry, so its
      // card purse is one the gate takes (`entryItemKeys`). An add-on without one is its own item.
      out.push({ ...base, id: entId(b.id, line), kind: t.kind, itemKey: t.itemKey ?? (t.kind === "entry" ? ENTRY_ITEM_KEY : t.id), label: t.name, sessionId, qty: it.qty, source: "ticket" });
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
 * What one unit of an entitlement cost when it was bought: the price on its booking line (what was set at
 * that moment, counter or online), or 0 for what came inside a pass. Recorded on the card ledger when the
 * unit goes onto a card.
 */
export function entitlementUnitPrice(booking: Pick<Booking, "id" | "items">, e: Pick<Entitlement, "id" | "source">): number {
  if (e.source !== "ticket") return 0;
  const prefix = `ent_${booking.id}_`;
  const line = e.id.startsWith(prefix) ? Number.parseInt(e.id.slice(prefix.length), 10) : NaN;
  return Number.isInteger(line) ? booking.items[line]?.unitPrice ?? 0 : 0;
}

/** Who gave a pass's member tags: recorded on the tag so only these are taken back when the booking is cancelled. */
const passGrant = (bookingId: string) => `pass:${bookingId}`;
/** The ops event that records a pass's tags were given (and, for a pass with nothing else in it, that they were given once). */
const PASS_TAGS_EVENT = "pass_tags";

/**
 * The member tags the passes on this booking carry (keys), and the phones they sit on; null when there is nothing to give.
 *
 * Phones: the number typed on the booking (what the box office, the card and the stalls know the guest by: a card's
 * holder number comes from it) and the buyer's own account number (online bookings, the wallet page). Usually the
 * same number. The shared walk-in account is never one of them (it is many strangers).
 */
async function passTags(b: Booking): Promise<{ hostId: string; phones: string[]; name: string | null; tags: string[] } | null> {
  if (!b.listingId) return null;
  const tickets = await repo.listings.ticketTypes([b.listingId]);
  const tags = new Set<string>();
  for (const it of b.items) {
    const t = tickets.find((x) => x.id === it.ticketTypeId);
    if (t?.kind === "pass") for (const tag of t.includes?.tags ?? []) if (tagKey(tag).length >= 2) tags.add(tagKey(tag));
  }
  if (!tags.size) return null;
  const listing = await repo.listings.byId(b.listingId);
  const user = await repo.users.byId(b.userId);
  const shared = isSharedWalkIn(user);
  const phones = [...new Set([phoneKey(b.attendee?.phone), shared ? null : phoneKey(user?.phone)].filter((p): p is string => !!p))];
  if (!listing || !phones.length) return null;
  return { hostId: listing.hostId, phones, name: b.attendee?.name || (shared ? null : user?.name ?? null) || null, tags: [...tags] };
}

/**
 * Give the member tags a booking's passes carry. A tag the phone already has is left as it is (and keeps whoever
 * gave it). Writes a `pass_tags` ops event, which is also how a pass with nothing but tags is given them only once.
 */
async function givePassTags(b: Booking): Promise<void> {
  const grant = await passTags(b);
  if (!grant) return;
  const now = new Date().toISOString();
  for (const phone of grant.phones) for (const tag of grant.tags) await repo.discounts.tags.add({ hostId: grant.hostId, phone, tag, name: grant.name, createdAt: now }, passGrant(b.id));
  await repo.festival.opsEvents.insert({
    id: newId("oe"), listingId: b.listingId!, kind: PASS_TAGS_EVENT, boothId: null, operatorId: "system", cardId: null, bookingId: b.id,
    data: { code: b.code, tags: grant.tags, summary: `Member tag given with the pass: ${grant.tags.map(tagLabel).join(", ")} · booking ${b.code}` }, createdAt: now,
  });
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
  if (!missing.length) {
    // A pass that carries nothing but member tags has no rows to mark the first time: its `pass_tags` event does.
    if (!existing.length && !(await repo.festival.opsEvents.listByListing(b.listingId, { kind: PASS_TAGS_EVENT, bookingId: b.id, limit: 1 })).length) await givePassTags(b);
    return existing;
  }
  let created = false;
  await repo.transaction(async () => {
    for (const e of missing) if (await repo.festival.entitlements.insertIfMissing(e)) created = true;
  });
  // The first time only (the caller that actually wrote the rows): give the buyer the member tags their pass carries.
  // Never on later reads, so a tag the organiser took away by hand stays away. No catch: this can run inside a
  // staff request's transaction, and `tags.add` never fails on a tag that is already there.
  if (created && !existing.length) await givePassTags(b);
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

/**
 * Take back the tags this booking's passes gave (only those: a tag given by hand stays). When the person still holds
 * another confirmed pass of the same organiser carrying the tag (the second pass found the tag already there, so it
 * was recorded against the first), it is given again in that booking's name.
 */
async function takeBackPassTags(b: Booking, grant: NonNullable<Awaited<ReturnType<typeof passTags>>>): Promise<void> {
  const removed: { phone: string; tag: string }[] = [];
  for (const phone of grant.phones) for (const tag of grant.tags) if (await repo.discounts.tags.removeGranted(grant.hostId, phone, tag, passGrant(b.id))) removed.push({ phone, tag });
  if (!removed.length) return;
  const others = (await repo.bookings.listByUser(b.userId)).filter((o) => o.id !== b.id && !!o.listingId && ENTITLED.includes(o.status));
  for (const o of others) {
    const still = await passTags(o);
    if (!still || still.hostId !== grant.hostId) continue;
    for (const r of removed) if (still.phones.includes(r.phone) && still.tags.includes(r.tag)) await repo.discounts.tags.add({ hostId: still.hostId, phone: r.phone, tag: r.tag, name: still.name, createdAt: new Date().toISOString() }, passGrant(o.id));
  }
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
  // The member tags this booking's pass gave go with it (only those: a tag given by hand, or by another pass, stays).
  const b = await repo.bookings.byId(bookingId);
  const grant = b ? await passTags(b).catch(() => null) : null;
  if (b && grant) await takeBackPassTags(b, grant).catch((err) => console.error("pass tag removal failed", bookingId, err));
  return repo.transaction(async () => {
    const before = await repo.festival.entitlements.byBooking(bookingId);
    await repo.festival.entitlements.revoke(bookingId);
    const after = await repo.festival.entitlements.byBooking(bookingId);
    const kept = new Set(after.map((e) => e.id));
    return { removed: before.filter((e) => !kept.has(e.id)), used: after };
  });
}
