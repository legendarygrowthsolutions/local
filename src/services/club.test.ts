import { describe, expect, it, vi } from "vitest";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow } from "@/test/fixtures";
import { CLUB_CONSENT } from "@/lib/club";
import { clubStatus, joinClub, leaveClub } from "./club";

const NOW = new Date("2026-12-14T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number });

describe("tonite membership", () => {
  it("joins with a consent record, turns offers on, and leaving turns them off", async () => {
    const u = await makeUser();
    expect(await clubStatus(u.id)).toEqual({ member: false, joinedAt: null });

    const joined = await joinClub(u, { source: "join_page", bookingId: null }, NOW);
    expect(joined.member).toBe(true);
    const row = await repo.club.get(u.id);
    expect(row).toMatchObject({ source: "join_page", consentText: CLUB_CONSENT, leftAt: null });
    expect((await repo.users.byId(u.id))?.notifications?.offers).toBe(true);

    // Joining twice keeps the first join.
    const again = await joinClub((await repo.users.byId(u.id))!, { source: "booking_done", bookingId: null }, new Date(NOW.getTime() + 60_000));
    expect(again.joinedAt).toBe(joined.joinedAt);

    await leaveClub((await repo.users.byId(u.id))!, NOW);
    expect((await clubStatus(u.id)).member).toBe(false);
    expect((await repo.club.get(u.id))?.leftAt).toBeTruthy();
    expect((await repo.users.byId(u.id))?.notifications?.offers).toBe(false);

    // Rejoining clears leftAt.
    await joinClub((await repo.users.byId(u.id))!, { source: "join_page", bookingId: null }, NOW);
    expect((await repo.club.get(u.id))?.leftAt).toBeNull();
    expect(await repo.club.countActive()).toBeGreaterThanOrEqual(1);
  });

  it("records the booking when joined from the confirmation page, and only the booker's own", async () => {
    const u = await makeUser();
    const other = await makeUser();
    const b = await repo.bookings.insert(bookingRow({ userId: u.id }));
    expect((await err(joinClub(other, { source: "booking_done", bookingId: b.id }, NOW)))?.status).toBe(404);
    await joinClub(u, { source: "booking_done", bookingId: b.id }, NOW);
    expect(await repo.club.get(u.id)).toMatchObject({ source: "booking_done", bookingId: b.id });
  });
});
