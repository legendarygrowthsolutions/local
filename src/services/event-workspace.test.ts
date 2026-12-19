import { beforeAll, describe, expect, it, vi } from "vitest";
import type { User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow, makeListing } from "@/test/fixtures";
import { eventWorkspace } from "./event-workspace";
import { checkIn, createTeamRole, resolveHostContext, type HostContext } from "./host";

const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number });

let owner: HostContext;
let showId: string;
let otherShowId: string;
beforeAll(async () => {
  await seedFestivalDemo(rootDb());
  owner = (await resolveHostContext((await repo.users.byId(D.ownerUserId)) as User))!;
  // Two ordinary one-night shows on the same host, next to the multi-day demo festival.
  showId = (await makeListing({ listing: { hostId: D.hostId, title: "Comedy Night", status: "live" } })).listing.id;
  otherShowId = (await makeListing({ listing: { hostId: D.hostId, title: "Jazz Evening", status: "live" } })).listing.id;
});

async function member(opts: { roleId?: string | null; scope?: string[] | null } = {}): Promise<HostContext> {
  const user = await makeUser();
  await repo.members.insert({ id: newId("hm"), hostId: D.hostId, userId: user.id, phone: user.phone, name: "Team", role: "manager", status: "active", invitedBy: D.ownerUserId, createdAt: NOW.toISOString(), scope: opts.scope ?? null, roleId: opts.roleId ?? null });
  return (await resolveHostContext(user, D.hostId))!;
}
const keys = async (ctx: HostContext, id: string) => (await eventWorkspace(ctx, id)).tabs.map((t) => t.key);

describe("event workspace tabs", () => {
  it("gives the owner every tab of a multi-day event, live stats first", async () => {
    expect(await keys(owner, D.listingId)).toEqual(["stats", "bookings", "checkin", "reports", "discounts", "setup", "edit"]);
  });

  it("has no live stats for an ordinary event", async () => {
    expect(await keys(owner, showId)).not.toContain("stats");
  });

  it("hides Event tools for a one-night show, and offers them once it runs over two days", async () => {
    expect(await keys(owner, showId)).not.toContain("setup");
    const twoDays = (await makeListing({ listing: { hostId: D.hostId, title: "Weekend Fest", status: "live", templateId: "tpl_ticket_multi" }, sessionDays: [20, 21] })).listing.id;
    expect(await keys(owner, twoDays)).toContain("setup");
  });

  it("shows only the tabs a role allows", async () => {
    const boxOffice = await createTeamRole(owner, { name: "Box office", permissions: ["bookings", "record", "checkin"] });
    expect(await keys(await member({ roleId: boxOffice.id }), D.listingId)).toEqual(["bookings", "checkin"]);
  });

  it("offers in the switcher only the events a member was given, and refuses the others", async () => {
    const ctx = await member({ scope: [showId] });
    expect((await eventWorkspace(ctx, showId)).events.map((e) => e.id)).toEqual([showId]);
    expect(await err(eventWorkspace(ctx, D.listingId))).toMatchObject({ status: 403 });
  });

  it("is a 404 for a listing of another host", async () => {
    const theirs = (await makeListing({ listing: { hostId: "h_mumbai_5", title: "Someone else's gig" } })).listing.id;
    expect(await err(eventWorkspace(owner, theirs))).toMatchObject({ status: 404 });
  });
});

describe("check-in inside an event", () => {
  it("refuses a ticket for another of the host's events, and admits this event's", async () => {
    const guest = await makeUser();
    const sessions = await repo.listings.sessions([otherShowId]);
    const s = sessions[0];
    const b = await repo.bookings.insert(
      bookingRow({ userId: guest.id, listingId: otherShowId, cityId: D.cityId, title: "Jazz Evening", status: "confirmed", startsAt: s.startsAt, endsAt: s.endsAt, items: [{ ticketTypeId: null, sessionId: s.id, resourceId: null, startsAt: s.startsAt, endsAt: s.endsAt, label: "Entry", qty: 1, unitPrice: 300 }] }),
    );
    const at = new Date(new Date(s.startsAt).getTime() + 60_000);
    const wrong = await checkIn(owner, b.code, at, { listingId: showId });
    expect(wrong).toMatchObject({ result: "invalid", message: "This ticket is for Jazz Evening, not this event" });
    expect((await repo.bookings.byCode(b.code))?.status).toBe("confirmed");
    expect((await checkIn(owner, b.code, at, { listingId: otherShowId })).result).toBe("ok");
  });
});
