import { describe, expect, it, vi } from "vitest";
import type { EventListingInput } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { repo } from "@/repositories";
import { addDays, todayIST } from "@/lib/time";
import { makeUser, setupTestDb } from "@/test/db";
import { managerSeesMoney, opsEventsFor, resolveOpsContext } from "./festival/ops-context";
import { hostBookings, hostDashboard, listHostListings, resolveHostContext, saveListing } from "./host";
import { flushReviewEmails } from "./review-emails";

const NOW = new Date("2026-12-23T18:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const HOST = "h_mumbai_5";
const input = (title: string): EventListingInput => ({
  kind: "event", title, categoryId: "cat_events", subcategoryId: null,
  summary: "A brand new integration test show",
  description: "A long enough description for the listing wizard to accept it without complaint.",
  ageLimit: "18+", languages: ["English"], areaId: "a_mumbai_bandra-west", venueName: "Test Hall", address: "12 Hill Road, Bandra West", media: [],
  templateId: "tpl_ticket_single",
  sessions: [{ date: addDays(todayIST(), 6), startMins: 1200, endMins: 1320, capacity: 0, label: "" }],
  tickets: [{ name: "Entry", description: "", price: 0, qty: 40, perOrderMax: 4, isPass: false, sessionIndex: null }],
  thingsToKnow: [], formFields: [], externalUrl: null,
});

describe("a superadmin opens any host's console", () => {
  it("gets the owner's access to a host they aren't on the team of, without a member row", async () => {
    const admin = await makeUser({ role: "admin" });
    const before = (await repo.members.listByHost(HOST)).length;
    const ctx = (await resolveHostContext(admin, HOST))!;
    expect(ctx).toMatchObject({ adminView: true, isOwner: true, scope: null, roleName: "Superadmin", host: { id: HOST } });
    expect(ctx.perms.has("money")).toBe(true);
    // The pages the host's team uses all load for them, money included.
    expect((await listHostListings(ctx)).length).toBeGreaterThan(0);
    expect(await hostDashboard(ctx)).toBeDefined();
    expect(await hostBookings(ctx, {})).toBeDefined();
    expect((await repo.members.listByHost(HOST)).length).toBe(before);
    expect(await repo.members.listByUser(admin.id)).toEqual([]);
  });

  it("is only for superadmins, only for the host they chose, and ends when the role is removed", async () => {
    const user = await makeUser();
    expect(await resolveHostContext(user, HOST)).toBeNull();
    const admin = await makeUser({ role: "admin" });
    expect(await resolveHostContext(admin)).toBeNull();
    expect(await resolveHostContext(admin, "h_does_not_exist")).toBeNull();
    expect((await resolveHostContext(admin, HOST))?.adminView).toBe(true);
    const demoted = (await repo.users.update(admin.id, { role: "user" }))!;
    expect(await resolveHostContext(demoted, HOST)).toBeNull();
  });

  it("a real team member is never treated as an admin view, even when they are a superadmin", async () => {
    const owner = (await repo.users.update("u_venue", { role: "admin" }))!;
    const ctx = (await resolveHostContext(owner, HOST))!;
    expect(ctx.adminView).toBeUndefined();
    expect(ctx.member.id).not.toMatch(/^admin_/);
    await repo.users.update("u_venue", { role: "user" });
  });

  it("their edit to a live listing applies straight away instead of queueing for their own review", async () => {
    const owner = (await resolveHostContext((await repo.users.byId("u_venue"))!, HOST))!;
    const { id } = await saveListing(owner, input("Admin View Night"), true);
    await repo.listings.update(id, { status: "live" });
    const sessions = await repo.listings.sessions([id]);
    const tickets = await repo.listings.ticketTypes([id]);
    const edit = input("Admin View Night, fixed");
    edit.sessions[0].id = sessions[0].id;
    edit.tickets[0].id = tickets[0].id;

    const admin = (await resolveHostContext(await makeUser({ role: "admin" }), HOST))!;
    expect(await saveListing(admin, edit, true, id)).toMatchObject({ status: "live", pendingReview: false });
    expect((await repo.listings.byId(id))!.title).toBe("Admin View Night, fixed");
    expect(await repo.revisions.pendingFor(id)).toBeNull();
    await flushReviewEmails();
  });
});

describe("a superadmin in the staff portal", () => {
  it("manages every festival, with money, and sees them all listed; others still see nothing", async () => {
    await seedFestivalDemo(rootDb());
    const admin = await makeUser({ role: "admin" });
    const ctx = (await resolveOpsContext(admin, D.listingId))!;
    expect(ctx).toMatchObject({ isManager: true, staff: null, boothIds: null, adminView: true });
    // The event's real owner is a manager in their own right, superadmin or not.
    const hostOwner = (await repo.members.listByHost(ctx.host.id)).find((m) => m.role === "owner" && m.userId)!;
    const owner = (await repo.users.update(hostOwner.userId!, { role: "admin" }))!;
    expect((await resolveOpsContext(owner, D.listingId))!.adminView).toBeUndefined();
    await repo.users.update(owner.id, { role: "user" });
    expect(await managerSeesMoney(admin, ctx.listing)).toBe(true);
    expect((await opsEventsFor(admin)).map((e) => e.listingId)).toContain(D.listingId);

    // As one of the event's staff: exactly that person's booths and permissions.
    const staff = (await repo.festival.staff.byListing(D.listingId)).find((s) => s.status === "active" && s.boothIds?.length)!;
    expect(await resolveOpsContext(admin, D.listingId, staff.id)).toMatchObject({ adminView: true, asStaff: true, isManager: false, permissions: staff.permissions, boothIds: staff.boothIds, user: { id: admin.id } });
    // A staff id from nowhere, a removed one, or a non-superadmin asking: no effect.
    expect(await resolveOpsContext(admin, D.listingId, "es_nope")).toMatchObject({ isManager: true });
    await repo.festival.staff.update(staff.id, { status: "removed" });
    expect(await resolveOpsContext(admin, D.listingId, staff.id)).toMatchObject({ isManager: true });
    await repo.festival.staff.update(staff.id, { status: "active" });

    const user = await makeUser();
    expect(await resolveOpsContext(user, D.listingId, staff.id)).toBeNull();
    expect(await resolveOpsContext(user, D.listingId)).toBeNull();
    expect(await opsEventsFor(user)).toEqual([]);
  });
});
