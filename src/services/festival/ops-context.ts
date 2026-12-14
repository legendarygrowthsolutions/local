import "server-only";
import { HOST_PERMISSIONS, OPS_PERMISSIONS, type Booth, type EventStaff, type FestivalSettings, type Host, type Listing, type OpsEventSummary, type OpsPermission, type User } from "@/contracts";
import { repo } from "@/repositories";
import { conflict, forbidden, notFound } from "../errors";
import { festivalOf } from "./config";
import { memberPermissions } from "../host-permissions";

/**
 * Who is operating an event in the staff portal (`/ops`), and what they may do.
 *
 * - Managers: the host's owner, and host members whose scope covers the listing. Every permission,
 *   every booth. They have no `event_staff` row (`staff` is null). Superadmins count as managers of
 *   every event (nothing is stored for it; what they do is recorded under their own account).
 * - Event staff: an active `event_staff` row for the listing, matched by account or, the first time,
 *   by phone (the row is then bound to the account). Their permissions and booths are the row's.
 * Anyone else has no access (null).
 */
export interface OpsContext {
  user: User;
  listing: Listing;
  host: Host;
  /** The listing's festival setup, defaults filled in (never disabled: a disabled listing has no context). */
  festival: FestivalSettings;
  staff: EventStaff | null;
  isManager: boolean;
  permissions: OpsPermission[];
  /** Booths this operator may work; null = every booth. */
  boothIds: string[] | null;
  /** A superadmin who isn't on this event's team, working it as a manager (or as one of its staff: `asStaff`). */
  adminView?: boolean;
  /**
   * A superadmin using the portal as one of the event's staff: that person's booths and permissions,
   * so they see exactly what the staff member sees. What they do is still recorded under their own
   * account, and "My shift" shows their own takings, not the staff member's.
   */
  asStaff?: boolean;
}

/** The host-team membership that lets this person run the event in the portal: in scope, and a role with Event tools. */
async function managerMembership(user: User, listing: Listing, host?: Host | null) {
  const members = await repo.members.listByUser(user.id); // active memberships only
  const m = members.find((x) => x.hostId === listing.hostId && (x.role === "owner" || x.scope === null || x.scope.includes(listing.id)));
  const h = m ? (host ?? (await repo.hosts.byId(listing.hostId))) : null;
  const perms = m && h ? await memberPermissions(h, m) : null;
  if (m && perms?.has("event_setup")) return { member: m, perms };
  // A superadmin who isn't on the team (or whose role there lacks Event tools) still gets in, with everything.
  return user.role === "admin" ? { member: null, perms: new Set(HOST_PERMISSIONS) } : null;
}

/** Rupee totals in the portal's stats for a host-team manager: their role needs See money. */
export async function managerSeesMoney(user: User, listing: Listing) {
  return !!(await managerMembership(user, listing))?.perms.has("money");
}

/**
 * The operator's context for one event, or null when the listing isn't a festival or they have no role in it.
 * `asStaffId` (a cookie the superadmin console sets) is honoured only for a superadmin who isn't on the team.
 */
export async function resolveOpsContext(user: User, listingId: string, asStaffId?: string | null): Promise<OpsContext | null> {
  const listing = await repo.listings.byId(listingId);
  const festival = listing ? festivalOf(listing) : null;
  if (!listing || !festival) return null;
  const host = await repo.hosts.byId(listing.hostId);
  if (!host) return null;
  const manager = await managerMembership(user, listing, host);
  if (manager && !manager.member && asStaffId) {
    const as = await repo.festival.staff.byId(asStaffId);
    if (as && as.listingId === listingId && as.status === "active")
      return { user, listing, host, festival, staff: as, isManager: false, permissions: as.permissions, boothIds: as.boothIds, adminView: true, asStaff: true };
  }
  if (manager) return { user, listing, host, festival, staff: null, isManager: true, permissions: [...OPS_PERMISSIONS], boothIds: null, ...(manager.member ? {} : { adminView: true }) };

  let staff = (await repo.festival.staff.byUser(user.id)).find((s) => s.listingId === listingId && s.status === "active") ?? null;
  if (!staff) {
    const byPhone = await repo.festival.staff.byListingPhone(listingId, user.phone);
    // First visit: the row was added by phone before this person had (or used) an account.
    if (byPhone && byPhone.status === "active" && (byPhone.userId === null || byPhone.userId === user.id))
      staff = byPhone.userId === user.id ? byPhone : await repo.festival.staff.update(byPhone.id, { userId: user.id, name: byPhone.name ?? user.name });
  }
  if (!staff) return null;
  return { user, listing, host, festival, staff, isManager: false, permissions: staff.permissions, boothIds: staff.boothIds };
}

/** Whether the operator may work at this booth (`boothIds: null` = every booth). */
export const canWorkBooth = (ctx: OpsContext, boothId: string) => ctx.boothIds === null || ctx.boothIds.includes(boothId);
/**
 * Whether a card's ledger row from `boothId` is shown to this operator. Counters that look after a guest's
 * card (issue, top-up, refund) see all of it; staff limited to some booths who only bill (stalls,
 * activities, gates) see just what happened at their own booths.
 */
export function seesCardRow(ctx: OpsContext, boothId: string | null): boolean {
  if (ctx.boothIds === null || ctx.permissions.some((p) => p === "issue_card" || p === "topup" || p === "refund")) return true;
  return !!boothId && ctx.boothIds.includes(boothId);
}

/**
 * Who may refund an entry made at `boothId`: anyone with the `refund` permission or who adds balance
 * (`topup`), at any booth; and staff who bill (`charge`) at that booth, for what was sold there.
 */
export const canRefundAt = (ctx: OpsContext, boothId: string | null) =>
  ctx.permissions.includes("refund") || ctx.permissions.includes("topup") || (ctx.permissions.includes("charge") && !!boothId && canWorkBooth(ctx, boothId));

/**
 * Throw 403 unless the operator has `permission` and, when a booth is named, may work there.
 * Doesn't check that the booth exists or belongs to the event: use `opsBooth` for that.
 */
export function assertOps(ctx: OpsContext, permission: OpsPermission, boothId?: string | null): void {
  if (!ctx.permissions.includes(permission)) throw forbidden("You don't have permission to do that at this event");
  if (boothId && !canWorkBooth(ctx, boothId)) throw forbidden("You aren't assigned to that booth");
}

/** Load a booth of this event the operator may work (optionally also requiring a permission). 404 if it isn't this event's or is switched off. */
export async function opsBooth(ctx: OpsContext, boothId: string, permission?: OpsPermission): Promise<Booth> {
  const booth = await repo.festival.booths.byId(boothId);
  if (!booth || booth.listingId !== ctx.listing.id || !booth.active) throw notFound("Booth not found");
  if (permission) assertOps(ctx, permission, boothId);
  else if (!canWorkBooth(ctx, boothId)) throw forbidden("You aren't assigned to that booth");
  return booth;
}

/** The events this person can open in the staff portal: festivals they manage, plus those they are active staff at. Soonest first. */
export async function opsEventsFor(user: User): Promise<OpsEventSummary[]> {
  const listings = new Map<string, Listing>();
  if (user.role === "admin") for (const l of await repo.listings.listAll()) listings.set(l.id, l);
  for (const m of await repo.members.listByUser(user.id)) {
    const host = await repo.hosts.byId(m.hostId);
    if (!host || !(await memberPermissions(host, m)).has("event_setup")) continue;
    for (const l of await repo.listings.listByHost(m.hostId)) if (m.role === "owner" || m.scope === null || m.scope.includes(l.id)) listings.set(l.id, l);
  }
  const rows = [...(await repo.festival.staff.byUser(user.id)), ...(await repo.festival.staff.byPhone(user.phone)).filter((s) => s.userId === null)];
  for (const s of rows) {
    if (s.status !== "active" || listings.has(s.listingId)) continue;
    const l = await repo.listings.byId(s.listingId);
    if (l) listings.set(l.id, l);
  }
  const festivals = [...listings.values()].filter((l) => festivalOf(l));
  const sessions = await repo.listings.sessions(festivals.map((l) => l.id));
  return festivals
    .map((l) => {
      const mine = sessions.filter((s) => s.listingId === l.id);
      return {
        listingId: l.id,
        title: l.title,
        venueName: l.venueName ?? "",
        startsAt: mine.reduce((m, s) => (m && m < s.startsAt ? m : s.startsAt), ""),
        endsAt: mine.reduce((m, s) => (m > s.endsAt ? m : s.endsAt), ""),
        walletEnabled: festivalOf(l)!.wallet.enabled,
      };
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.listingId.localeCompare(b.listingId));
}

/**
 * Run one state-changing staff action exactly once per idempotency key.
 *
 * Everything happens in ONE transaction: the key is claimed in `ops_requests`, `fn` does the work
 * (balances, ledger rows, redemptions, bookings ... all tagged with `key` as their `requestId`), and
 * its return value is stored against the key. A repeat of the key returns that stored value and
 * runs nothing. If `fn` throws, the transaction rolls back, the key is released with it, and the
 * device may retry the same key.
 *
 * Rules for `fn`:
 * - Return something JSON-serialisable; a replay gets it back through JSON (dates as strings, no `undefined`).
 * - Database work only. On Postgres / MySQL the transaction is retried after a serialisation
 *   conflict, so `fn` can run more than once before one run commits. Send messages, call gateways
 *   and queue notifications AFTER `withOpsRequest` returns.
 * - Don't catch database errors inside it and carry on (a failed statement aborts a Postgres transaction).
 *
 * A key already used for a different `kind` answers 409 `idempotency_mismatch` (a device bug, not a retry).
 */
export async function withOpsRequest<T>(ctx: OpsContext, key: string, kind: string, fn: () => Promise<T>): Promise<T> {
  const listingId = ctx.listing.id;
  const replay = (prev: { kind: string; result: unknown }) => {
    if (prev.kind !== kind) throw conflict("That request id was already used for something else", "idempotency_mismatch");
    return prev.result as T;
  };
  return repo.transaction(async () => {
    const prev = await repo.festival.opsRequests.get(listingId, key);
    if (prev) return replay(prev);
    const mine = await repo.festival.opsRequests.claim({ listingId, key, kind, operatorId: ctx.user.id, createdAt: new Date().toISOString() });
    if (!mine) {
      // Lost a race with the same key: the winner has committed (its row is why the claim failed).
      const won = await repo.festival.opsRequests.get(listingId, key);
      if (won) return replay(won);
      throw conflict("That request is already being processed. Try again in a moment.", "request_in_progress");
    }
    const result = await fn();
    await repo.festival.opsRequests.saveResult(listingId, key, result);
    return result;
  });
}
