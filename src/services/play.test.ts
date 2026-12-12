import { beforeAll, describe, expect, it } from "vitest";
import { splitBill, type City, type CreatePlaySession, type Venue } from "@/contracts";
import { courtCost } from "@/lib/play-cost";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "./errors";
import { cancelPlaySession, createPlaySession, getPlayGroup, getVenueOpenGames, joinPlaySession, leavePlaySession, listPlayGroups } from "./play";

const now = setupTestDb(new Date("2026-12-11T12:00:00+05:30"));
const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();

async function code(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return e.code;
    throw e;
  }
  return null;
}

let city: City;
let venue: Venue;
let sport: string;
const input = (patch: Partial<CreatePlaySession> = {}): CreatePlaySession => ({ city: city.slug, sport, venueId: venue.id, startsAt: inHours(5), durationMins: 60, spots: 3, ...patch });

beforeAll(async () => {
  const cities = await repo.cities.listAll();
  for (const c of cities) {
    const v = (await repo.venues.listLive(c.id)).find((x) => x.sports.length);
    if (v) {
      city = c;
      venue = v;
      sport = v.sports[0];
      break;
    }
  }
});

describe("open games", () => {
  it("splits a bill evenly, rounding up so the shares cover it", () => {
    expect(splitBill(1200, 4)).toBe(300);
    expect(splitBill(1000, 3)).toBe(334);
    expect(splitBill(500, 0)).toBe(500);
  });

  it("a group lists every venue for the sport and the games posted there", async () => {
    const host = await makeUser({ name: "Asha Rao" });
    const s = await createPlaySession(host.id, input(), now);
    const g = (await getPlayGroup(city.slug, sport, null, now))!;
    expect(g.venues.map((v) => v.id)).toContain(venue.id);
    expect(g.venues.every((v) => v.lat && v.lng)).toBe(true);
    const seen = g.sessions.find((x) => x.id === s.id)!;
    expect(seen).toMatchObject({ spots: 3, joined: 0, spotsLeft: 3, role: null });
    expect((await listPlayGroups(city, now)).find((x) => x.slug === sport)!.games).toBeGreaterThan(0);
    expect(await getPlayGroup(city.slug, "no-such-sport", null, now)).toBeNull();
  });

  it("shows first names only, and numbers only to people in the same game", async () => {
    const host = await makeUser({ name: "Asha Rao" });
    const player = await makeUser({ name: "Vikram Shah" });
    const outsider = await makeUser({ name: "Someone Else" });
    const s = await createPlaySession(host.id, input(), now);
    const joined = await joinPlaySession(player.id, s.id, now);
    expect(joined.role).toBe("player");
    expect(joined.players).toEqual([
      { name: "Asha", avatar: null, host: true, you: false, phone: host.phone },
      { name: "Vikram", avatar: null, host: false, you: true, phone: player.phone },
    ]);
    for (const viewer of [null, outsider.id]) {
      const v = (await getPlayGroup(city.slug, sport, viewer, now))!.sessions.find((x) => x.id === s.id)!;
      expect(v.role).toBeNull();
      expect(v.players.map((p) => p.name)).toEqual(["Asha", "Vikram"]);
      expect(JSON.stringify(v)).not.toContain(host.phone);
      expect(JSON.stringify(v)).not.toContain(player.phone);
    }
    const asHost = (await getPlayGroup(city.slug, sport, host.id, now))!.sessions.find((x) => x.id === s.id)!;
    expect(asHost.role).toBe("host");
    expect(asHost.players[1].phone).toBe(player.phone);
  });

  it("never seats more players than there are spots, even when they join at once", async () => {
    const host = await makeUser();
    const s = await createPlaySession(host.id, input({ spots: 2 }), now);
    const users = await Promise.all(Array.from({ length: 5 }, () => makeUser()));
    const results = await Promise.all(users.map((u) => code(joinPlaySession(u.id, s.id, now))));
    expect(results.filter((r) => r === null)).toHaveLength(2);
    expect(results.filter((r) => r === "full")).toHaveLength(3);
    const after = (await repo.play.byId(s.id))!;
    expect(after.joined).toBe(2);
    expect(await repo.play.players([s.id])).toHaveLength(2);
  });

  it("costs a game from the venue's own rates, peak hours included, and splits it", async () => {
    const rate = (await getPlayGroup(city.slug, sport, null, now))!.venues.find((v) => v.id === venue.id)!.rate!;
    expect(rate.priceBase).toBeGreaterThan(0);
    const host = await makeUser();
    const a = await makeUser();
    const s = await createPlaySession(host.id, input({ spots: 1, durationMins: 90 }), now);
    const expected = courtCost(rate, inHours(5), 90);
    expect(s).toMatchObject({ totalCost: expected.total, perHour: expected.perHour, split: { now: expected.total, ifFull: splitBill(expected.total, 2) } });
    expect((await joinPlaySession(a.id, s.id, now)).split).toEqual({ now: splitBill(expected.total, 2), ifFull: splitBill(expected.total, 2) });
  });

  it("the court rate follows the peak windows", () => {
    const rate = { priceBase: 400, pricePeak: 600, peak: [{ days: [0, 1, 2, 3, 4, 5, 6], fromMins: 18 * 60, toMins: 22 * 60 }] };
    expect(courtCost(rate, "2026-12-11T10:00:00+05:30", 60)).toEqual({ total: 400, perHour: 400 });
    expect(courtCost(rate, "2026-12-11T19:00:00+05:30", 90)).toEqual({ total: 900, perHour: 600 });
    // 5:30 PM for an hour: half at the usual rate, half at peak.
    expect(courtCost(rate, "2026-12-11T17:30:00+05:30", 60)).toEqual({ total: 500, perHour: 500 });
  });

  it("joining twice keeps one spot; leaving frees it and hides the numbers again", async () => {
    const host = await makeUser();
    const a = await makeUser();
    const s = await createPlaySession(host.id, input({ spots: 1 }), now);
    await joinPlaySession(a.id, s.id, now);
    expect((await joinPlaySession(a.id, s.id, now)).joined).toBe(1);
    const left = await leavePlaySession(a.id, s.id, now);
    expect(left).toMatchObject({ joined: 0, spotsLeft: 1, role: null });
    expect(left.players[0].phone).toBeUndefined();
    expect(await code(leavePlaySession(a.id, s.id, now))).toBe("not_joined");
  });

  it("refuses bad games: past times, other cities' venues, the host joining, too many at once", async () => {
    const host = await makeUser();
    expect(await code(createPlaySession(host.id, input({ startsAt: inHours(-1) }), now))).toBe("past");
    expect(await code(createPlaySession(host.id, input({ startsAt: inHours(24 * 40) }), now))).toBe("too_far");
    expect(await code(createPlaySession(host.id, input({ venueId: "v_nope" }), now))).toBe("bad_venue");
    expect(await code(createPlaySession(host.id, input({ sport: "no-such-sport" }), now))).toBe("not_found");
    const s = await createPlaySession(host.id, input(), now);
    expect(await code(joinPlaySession(host.id, s.id, now))).toBe("host");
    for (let i = 0; i < 4; i++) await createPlaySession(host.id, input({ startsAt: inHours(6 + i) }), now);
    expect(await code(createPlaySession(host.id, input(), now))).toBe("too_many");
  });

  it("a venue's page gets its games that still need players, without numbers", async () => {
    const other = (await repo.venues.listLive(city.id)).find((v) => v.id !== venue.id && v.sports.length)!;
    const host = await makeUser({ name: "Meera Iyer" });
    const a = await makeUser();
    const open = await createPlaySession(host.id, input({ venueId: venue.id, startsAt: inHours(3), spots: 2 }), now);
    const full = await createPlaySession(host.id, input({ venueId: venue.id, startsAt: inHours(4), spots: 1 }), now);
    await joinPlaySession(a.id, full.id, now);
    const games = await getVenueOpenGames(city, venue, now);
    expect(games.some((g) => g.id === open.id)).toBe(true);
    expect(games.some((g) => g.id === full.id)).toBe(false);
    expect(games.every((g) => g.venue.id === venue.id && g.spotsLeft > 0 && g.role === null)).toBe(true);
    expect([...games].sort((x, y) => x.startsAt.localeCompare(y.startsAt))).toEqual(games);
    expect(JSON.stringify(games)).not.toContain(host.phone);
    // Started games and other venues' games stay off this page.
    expect((await getVenueOpenGames(city, venue, new Date(now.getTime() + 3.5 * 3_600_000))).some((g) => g.id === open.id)).toBe(false);
    expect((await getVenueOpenGames(city, other, now)).some((g) => g.id === open.id)).toBe(false);
  });

  it("only the host cancels; a cancelled or finished game leaves the group and can't be joined", async () => {
    const host = await makeUser();
    const other = await makeUser();
    const s = await createPlaySession(host.id, input(), now);
    expect(await code(cancelPlaySession(other.id, s.id, now))).toBe("forbidden");
    const later = new Date(now.getTime() + 7 * 3_600_000);
    expect(await code(joinPlaySession(other.id, s.id, later))).toBe("ended");
    expect((await getPlayGroup(city.slug, sport, null, later))!.sessions.some((x) => x.id === s.id)).toBe(false);
    await cancelPlaySession(host.id, s.id, now);
    expect(await code(joinPlaySession(other.id, s.id, now))).toBe("cancelled");
    expect((await getPlayGroup(city.slug, sport, null, now))!.sessions.some((x) => x.id === s.id)).toBe(false);
  });
});
