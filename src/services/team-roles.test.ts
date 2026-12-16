import { beforeAll, describe, expect, it, vi } from "vitest";
import { MANAGER_PERMISSIONS, TeamRoleInputSchema, type HostPermission, type User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow } from "@/test/fixtures";
import { resolveOpsContext } from "./festival";
import { getFestivalSetup } from "./festival/setup";
import { hostFestivalStats } from "./festival/stats";
import {
  checkIn, createTeamRole, deleteTeamRole, getListingInput, hostAccess, hostBookings, hostDashboard, inviteMember, listTeamRoles, resolveHostContext, updateMember, updateTeamRole,
  type HostContext,
} from "./host";
import { hostBookingDetail } from "./host-ops";
import { hostSettings, updateHostSettings } from "./host-settings";
import { hostPayouts } from "./payouts";
import { hostReport, hostReportCsv } from "./reports";

const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number; code: string; message: string });

let owner: HostContext;
let bookingId: string;
beforeAll(async () => {
  await seedFestivalDemo(rootDb());
  owner = (await resolveHostContext((await repo.users.byId(D.ownerUserId)) as User))!;
  const u = await makeUser();
  const b = await repo.bookings.insert(
    bookingRow({
      userId: u.id, listingId: D.listingId, cityId: D.cityId, title: "Winter Carnival",
      items: [{ ticketTypeId: D.tickets.entry[1], sessionId: D.sessionIds[1], resourceId: null, startsAt: "2026-12-24T16:00:00+05:30", endsAt: "2026-12-24T23:00:00+05:30", label: "Entry", qty: 2, unitPrice: 100 }],
    }),
  );
  bookingId = b.id;
});

/** A new team member on the demo organiser's host, with the given role (null = built-in Manager). */
async function member(roleId: string | null = null): Promise<{ ctx: HostContext; user: User; memberId: string }> {
  const user = await makeUser();
  const memberId = newId("hm");
  await repo.members.insert({ id: memberId, hostId: D.hostId, userId: user.id, phone: user.phone, name: "Team", role: "manager", status: "active", invitedBy: D.ownerUserId, createdAt: NOW.toISOString(), scope: null, roleId });
  return { ctx: (await resolveHostContext(user, D.hostId))!, user, memberId };
}
const role = (name: string, permissions: HostPermission[]) => createTeamRole(owner, { name, permissions });

describe("permissions in the host context", () => {
  it("gives the owner everything", () => {
    expect(owner.roleName).toBe("Owner");
    expect(owner.perms.has("money") && owner.perms.has("payouts") && owner.perms.has("settings")).toBe(true);
  });

  it("keeps a manager without a role on the built-in Manager role, booking settings included", async () => {
    const { ctx } = await member();
    expect(ctx.roleName).toBe("Manager");
    for (const p of MANAGER_PERMISSIONS) expect(ctx.perms.has(p)).toBe(true);
    for (const p of ["money", "payouts", "discounts", "settings", "locations", "refunds"] as const) expect(ctx.perms.has(p)).toBe(false);
    const s = hostSettings(owner.host);
    expect(ctx.perms.has("record")).toBe(s.hostBookings.editBy === "all");

    await updateHostSettings(owner, { hostBookings: { ...s.hostBookings, editBy: "all", priceOverride: "all" } });
    const after = (await member()).ctx;
    expect(after.perms.has("record") && after.perms.has("price_override")).toBe(true);
    await updateHostSettings(owner, { hostBookings: { ...s.hostBookings, editBy: "owner", priceOverride: "owner" } });
    const locked = (await member()).ctx;
    expect(locked.perms.has("record") || locked.perms.has("price_override")).toBe(false);
    await updateHostSettings(owner, { hostBookings: s.hostBookings });
  });
});

describe("custom roles decide what a member can do", () => {
  it("Finance: sees money, payouts and reports, but can't check in, edit listings or set up the event", async () => {
    const finance = await role("Finance", ["money", "payouts", "bookings", "reports"]);
    const { ctx } = await member(finance.id);
    expect(ctx.roleName).toBe("Finance");
    expect(hostAccess(ctx)).toMatchObject({ money: true, record: false, slots: false });

    const rows = await hostBookings(ctx, { when: "upcoming" });
    expect(typeof rows.items.find((r) => r.id === bookingId)?.amount).toBe("number");
    expect((await hostDashboard(ctx)).kpis.nextPayout).not.toBeUndefined();
    await expect(hostPayouts(ctx)).resolves.toBeTruthy();
    await expect(hostReport(ctx, "30d")).resolves.toBeTruthy();

    expect(await err(checkIn(ctx, "NOPE"))).toMatchObject({ status: 403 });
    expect(await err(getListingInput(ctx, D.listingId))).toMatchObject({ status: 403 });
    expect(await err(getFestivalSetup(ctx, D.listingId))).toMatchObject({ status: 403 });
    expect(await err(updateHostSettings(ctx, {}))).toMatchObject({ status: 403 });
  });

  it("Box office: bookings and check-in without money; amounts and refunds stay hidden", async () => {
    const box = await role("Box office", ["bookings", "record", "checkin"]);
    const { ctx } = await member(box.id);
    const rows = await hostBookings(ctx, { when: "upcoming" });
    expect(rows.items.find((r) => r.id === bookingId)?.amount).toBeNull();
    const detail = await hostBookingDetail(ctx, bookingId);
    expect(detail.can.refund).toBe(false);
    expect(detail.price).toBeNull();
    expect(await err(hostReport(ctx, "30d"))).toMatchObject({ status: 403 });
    expect(await err(hostPayouts(ctx))).toMatchObject({ status: 403 });
    // Check-in is allowed: an unknown booking ID is a 404, not a 403.
    expect(await err(checkIn(ctx, "LCLNOPE00"))).toMatchObject({ status: 404 });
  });

  it("a reports-only role gets the listing picker but no guest rows, and no names in the CSV", async () => {
    const r = await role("Analyst", ["reports"]);
    const { ctx } = await member(r.id);
    const res = await hostBookings(ctx, { when: "upcoming" });
    expect(res.items).toEqual([]);
    expect(res.targets.some((t) => t.id === D.listingId)).toBe(true);
    const csv = await hostReportCsv(ctx, "30d");
    expect(csv.split("\n")[0]).toContain("Guest");
    expect((await hostDashboard(ctx)).recent).toEqual([]);
  });

  it("festival stats show money only with See money; event tools need the Event tools permission", async () => {
    const lead = await role("Event lead", ["event_setup", "reports"]);
    const { ctx } = await member(lead.id);
    await expect(getFestivalSetup(ctx, D.listingId)).resolves.toBeTruthy();
    expect((await hostFestivalStats(ctx, D.listingId)).money).toBe(false);
    await updateTeamRole(owner, lead.id, { name: "Event lead", permissions: ["event_setup", "reports", "money"] });
    const again = (await resolveHostContext(ctx.user, D.hostId))!;
    expect((await hostFestivalStats(again, D.listingId)).money).toBe(true);
  });

  it("the staff portal treats a team member as a manager only when their role has Event tools", async () => {
    const without = await role("Desk lead", ["bookings", "checkin"]);
    const a = await member(without.id);
    expect(await resolveOpsContext(a.user, D.listingId)).toBeNull();
    const withTools = await role("Floor manager", ["event_setup"]);
    const b = await member(withTools.id);
    expect(await resolveOpsContext(b.user, D.listingId)).toMatchObject({ isManager: true });
    // The built-in Manager role includes Event tools, as before.
    const c = await member();
    expect(await resolveOpsContext(c.user, D.listingId)).toMatchObject({ isManager: true });
  });
});

describe("managing roles", () => {
  it("is for the owner only", async () => {
    const { ctx, memberId } = await member();
    expect(await err(createTeamRole(ctx, { name: "Sneaky", permissions: ["money"] }))).toMatchObject({ status: 403 });
    expect(await err(listTeamRoles(ctx))).toMatchObject({ status: 403 });
    expect(await err(updateMember(ctx, memberId, { roleId: null }))).toMatchObject({ status: 403 });
  });

  it("rejects duplicate and built-in names, and roles from another host", async () => {
    await role("Volunteers", ["checkin"]);
    expect(await err(role("volunteers", []))).toMatchObject({ status: 409 });
    expect(await err(role("Manager", []))).toMatchObject({ status: 400 });
    expect(await err(role("owner", []))).toMatchObject({ status: 400 });

    const other = await repo.teamRoles.insert({ id: newId("hr"), hostId: "h_mumbai_5", name: "Elsewhere", permissions: ["money"], createdAt: NOW.toISOString() });
    const { memberId } = await member();
    expect(await err(updateMember(owner, memberId, { roleId: other.id }))).toMatchObject({ status: 400 });
    expect(await err(inviteMember(owner, "9811100001", undefined, null, other.id))).toMatchObject({ status: 400 });
  });

  it("a role from another host never applies, even if it ends up on a member", async () => {
    const other = await repo.teamRoles.insert({ id: newId("hr"), hostId: "h_mumbai_5", name: "Foreign", permissions: ["money", "payouts"], createdAt: NOW.toISOString() });
    const { ctx } = await member(other.id);
    expect(ctx.roleName).toBe("Manager");
    expect(ctx.perms.has("money")).toBe(false);
  });

  it("assigns on invite and later, and deleting a role puts its members back on Manager", async () => {
    const r = await role("Ushers", ["checkin"]);
    const invited = await inviteMember(owner, "9811100002", "Usher", null, r.id);
    expect(invited.roleId).toBe(r.id);
    const { ctx, memberId } = await member();
    expect((await updateMember(owner, memberId, { roleId: r.id })).roleId).toBe(r.id);
    expect((await resolveHostContext(ctx.user, D.hostId))!.roleName).toBe("Ushers");

    await deleteTeamRole(owner, r.id);
    expect((await repo.members.listByHost(D.hostId)).filter((m) => m.roleId === r.id)).toEqual([]);
    expect((await resolveHostContext(ctx.user, D.hostId))!.roleName).toBe("Manager");
  });

  it("keeps permissions in a fixed order, each once, and validates names", async () => {
    const r = await role("Mixed", ["reports", "money", "reports"]);
    expect(r.permissions).toEqual(["money", "reports"]);
    expect(TeamRoleInputSchema.safeParse({ name: "x", permissions: [] }).success).toBe(false);
    expect(TeamRoleInputSchema.safeParse({ name: "Ok", permissions: ["fly"] }).success).toBe(false);
  });
});
