import { beforeAll, describe, expect, it, vi } from "vitest";
import { OpsIssueCardSchema, OpsTopupSchema, type Booking, type User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow } from "@/test/fixtures";
import { buildFestivalLines, ensureEntitlements, resolveOpsContext, type OpsContext } from ".";
import { lookupPublicWallet, publicWallet, walletPageListing, WALLET_LOOKUP_LIMITS } from "./public-wallet";
import { cardView, issueCard, topupCard } from "./wallet";

// Day 1 of the demo festival (23-26 Dec 2026, 16:00-23:00 IST).
const DAY1 = new Date("2026-12-23T18:00:00+05:30");
vi.setSystemTime(DAY1);
setupTestDb(DAY1);

const L = D.listingId;
const T = D.tickets;
let desk: OpsContext;
let n = 0;
const key = () => `pw-${process.pid}-${++n}-${newId("k")}`.slice(0, 60);
const uid = () => `PWCARD${String(++n).padStart(4, "0")}`;
const freshPhone = () => `96${String(10000000 + Math.floor(Math.random() * 89_999_999)).slice(-8)}`;

async function book(user: User, tickets: { ticketTypeId: string; qty: number }[], patch: Partial<Booking> = {}) {
  const listing = (await repo.listings.byId(L))!;
  const tpl = (await repo.templates.byId(listing.templateId))!;
  const lines = await buildFestivalLines(listing, tpl, { tickets }, DAY1, { channel: "online", userId: user.id, ignoreOrderLimits: true });
  const total = lines.subtotal;
  return repo.bookings.insert(bookingRow({ userId: user.id, listingId: L, cityId: D.cityId, title: "Winter Carnival", items: lines.items, startsAt: lines.startsAt, endsAt: lines.endsAt, createdAt: DAY1.toISOString(), price: { subtotal: total, discount: 0, convenienceFee: 0, gstOnFee: 0, total }, attendee: { name: user.name ?? "Guest", phone: user.phone, answers: {} }, ...patch }));
}

/** A guest with Day 1 entry + Movie Night, and a card holding ₹500 and the Movie Night credit (entry left to collect). */
async function guestWithCard() {
  const user = await makeUser({ name: "Riya Sharma", phone: freshPhone() });
  const booking = await book(user, [{ ticketTypeId: T.entry[0], qty: 1 }, { ticketTypeId: T.movie[0], qty: 1 }]);
  const movie = (await ensureEntitlements(booking.id)).find((e) => e.itemKey === "movie-night")!;
  const CARD = uid();
  await issueCard(desk, OpsIssueCardSchema.parse({ uid: CARD, boothId: D.booths.desk, bookingId: booking.id, loadCredits: [{ entitlementId: movie.id, qty: 1 }], expectedTotal: 0, version: await repo.listings.opsVersion(L), idempotencyKey: key() }), DAY1);
  await topupCard(desk, CARD, OpsTopupSchema.parse({ amount: 500, method: "upi", boothId: D.booths.topup, idempotencyKey: key() }), DAY1);
  return { user, booking, CARD };
}

beforeAll(async () => {
  await seedFestivalDemo(rootDb(), { setup: "card" });
  desk = (await resolveOpsContext(await makeUser({ phone: D.staff.desk.phone, name: "Dev" }), L))!;
});

describe("publicWallet", () => {
  it("an unknown number answers the same empty shape, not a 404", async () => {
    expect(await publicWallet(L, freshPhone(), { verified: false, now: DAY1 })).toEqual({ verified: false, name: null, memberTags: [], cards: [], toCollect: [], recent: [] });
    expect(await publicWallet(L, "12345", { verified: true, now: DAY1 })).toEqual({ verified: true, name: null, memberTags: [], cards: [], toCollect: [], recent: [] });
  });

  it("unverified: balances and credits only, no name and no transactions", async () => {
    const { user, CARD } = await guestWithCard();
    const view = await publicWallet(L, user.phone, { verified: false, now: DAY1 });
    expect(view).toMatchObject({ verified: false, name: null, recent: [], memberTags: [] });
    expect(view.cards).toEqual([{ last4: CARD.slice(-4), status: "active", cash: 500, credits: [{ label: "Movie Night", dayLabel: "Day 1", balance: 1, validToday: true, entry: false }] }]);
    // Entry is on the card at this event, and Day 1's wasn't loaded yet.
    expect(view.toCollect).toEqual([{ label: "Entry", dayLabel: "Day 1", qty: 1, entry: true }]);
    expect(JSON.stringify(view)).not.toContain(CARD);
    expect(JSON.stringify(view)).not.toContain("Riya");
  });

  it("verified: the name and the card's recent rows, newest first, in plain words", async () => {
    const { user } = await guestWithCard();
    const view = await publicWallet(L, user.phone, { verified: true, now: DAY1 });
    expect(view.name).toBe("Riya Sharma");
    expect(view.recent.map((r) => [r.type, r.label, r.amount, r.money])).toEqual([
      ["topup", "Money added", 500, true],
      ["credit_load", "Movie Night · Day 1 added", 1, false],
    ]);
    expect(view.recent[0].boothName).toBe("Recharge Counter");
  });

  it("toCollect lists what a pass gives that isn't on a card yet, and its member tag shows", async () => {
    const user = await makeUser({ name: "Vikram", phone: freshPhone() });
    await book(user, [{ ticketTypeId: T.membership, qty: 1 }]);
    const view = await publicWallet(L, user.phone, { verified: false, now: DAY1 });
    expect(view.cards).toEqual([]);
    expect(view.memberTags).toEqual(["VIP"]);
    expect(view.toCollect).toEqual([
      { label: "Entry", dayLabel: "Day 1", qty: 1, entry: true },
      { label: "Entry", dayLabel: "Day 2", qty: 1, entry: true },
      { label: "Entry", dayLabel: "Day 3", qty: 1, entry: true },
      { label: "Entry", dayLabel: "Day 4", qty: 1, entry: true },
      { label: "Go-Karting ride", dayLabel: null, qty: 1, entry: false },
      { label: "Movie Night", dayLabel: null, qty: 1, entry: false },
    ]);
  });

  it("never shows the shared walk-in account, even if a number resolved to it", async () => {
    const shared = await makeUser({ phone: `walkin-${D.hostId}`, name: "Walk-in" });
    await book(shared, [{ ticketTypeId: T.entry[0], qty: 3 }, { ticketTypeId: T.movie[0], qty: 3 }], { attendee: { name: "Someone", phone: "", answers: {} } });
    const spy = vi.spyOn(repo.users, "byPhone").mockResolvedValue(shared);
    try {
      expect(await publicWallet(L, freshPhone(), { verified: true, now: DAY1 })).toEqual({ verified: true, name: null, memberTags: [], cards: [], toCollect: [], recent: [] });
    } finally {
      spy.mockRestore();
    }
  });
});

describe("a different film each evening under one add-on", () => {
  const films = ["Movie: Kabhi Khushi Kabhi Gham", "Movie: Yeh Jawani hai Dewani", "Movie: Zindagi Na Milegi Dobara", "Movie: Hera Pheri"];

  it("names each credit by its own day's film, and a pass credit by neither, for the guest and for staff", async () => {
    try {
      for (const [i, id] of T.movie.entries()) await repo.listings.updateTicketType(id, { name: films[i] });
      const user = await makeUser({ name: "Asha", phone: freshPhone() });
      const booking = await book(user, [{ ticketTypeId: T.entry[3], qty: 1 }, { ticketTypeId: T.movie[3], qty: 1 }, { ticketTypeId: T.passTier1, qty: 1 }]);
      const movies = (await ensureEntitlements(booking.id)).filter((e) => e.itemKey === "movie-night");
      expect(movies).toHaveLength(2);
      const CARD = uid();
      await issueCard(desk, OpsIssueCardSchema.parse({ uid: CARD, boothId: D.booths.desk, bookingId: booking.id, loadCredits: movies.map((e) => ({ entitlementId: e.id, qty: 1 })), expectedTotal: 0, version: await repo.listings.opsVersion(L), idempotencyKey: key() }), DAY1);
      const want = [[films[3], "Day 4"], ["Movie Night", null]];

      const view = await publicWallet(L, user.phone, { verified: true, now: DAY1 });
      expect(view.cards[0].credits.map((c) => [c.label, c.dayLabel])).toEqual(want);
      expect(view.recent.map((r) => r.label).sort()).toEqual(["Movie Night added", `${films[3]} · Day 4 added`]);

      const [card] = await repo.festival.cards.byBookings([booking.id]);
      expect((await cardView(desk, card, DAY1)).credits.map((c) => [c.label, c.dayLabel])).toEqual(want);
    } finally {
      for (const id of T.movie) await repo.listings.updateTicketType(id, { name: "Movie Night" });
    }
  });
});

describe("lookupPublicWallet", () => {
  const setOtp = async (otp: boolean) => {
    const listing = (await repo.listings.byId(L))!;
    await repo.listings.update(L, { festival: { ...listing.festival!, walletPage: { enabled: true, otp } } });
  };

  it("login code on: signed out is 401, another number 403, your own number the full view", async () => {
    await setOtp(true);
    const { user } = await guestWithCard();
    const other = await makeUser({ phone: freshPhone() });
    await expect(lookupPublicWallet(L, user.phone, { me: null, ip: "1.1.1.1", now: DAY1 })).rejects.toMatchObject({ status: 401 });
    await expect(lookupPublicWallet(L, user.phone, { me: other, ip: "1.1.1.1", now: DAY1 })).rejects.toMatchObject({ status: 403 });
    const mine = await lookupPublicWallet(L, user.phone, { me: user, ip: "1.1.1.1", now: DAY1 });
    expect(mine).toMatchObject({ verified: true, name: "Riya Sharma" });
    expect(mine.recent.length).toBeGreaterThan(0);
  });

  it("login code off: anyone gets balances only, rate limited per number", async () => {
    await setOtp(false);
    const { user } = await guestWithCard();
    const view = await lookupPublicWallet(L, user.phone, { me: null, ip: "2.2.2.2", now: DAY1 });
    expect(view).toMatchObject({ verified: false, name: null, recent: [] });
    expect(view.cards[0].cash).toBe(500);
    // Your own number while signed in is the full view.
    expect(await lookupPublicWallet(L, user.phone, { me: user, ip: "2.2.2.2", now: DAY1 })).toMatchObject({ verified: true });
    const phone = freshPhone();
    for (let i = 0; i < WALLET_LOOKUP_LIMITS.phone.max; i++) await lookupPublicWallet(L, phone, { me: null, ip: `3.3.3.${i}`, now: DAY1 });
    await expect(lookupPublicWallet(L, phone, { me: null, ip: "3.3.3.250", now: DAY1 })).rejects.toMatchObject({ status: 429 });
  });

  it("404 when the page is off or the listing isn't a festival", async () => {
    const listing = (await repo.listings.byId(L))!;
    await repo.listings.update(L, { festival: { ...listing.festival!, walletPage: { enabled: false, otp: true } } });
    await expect(lookupPublicWallet(L, freshPhone(), { me: null, ip: "4.4.4.4", now: DAY1 })).rejects.toMatchObject({ status: 404 });
    await expect(walletPageListing("nagpur", D.slug)).rejects.toMatchObject({ status: 404 });
    await repo.listings.update(L, { festival: { ...listing.festival!, walletPage: { enabled: true, otp: true } } });
    expect((await walletPageListing("nagpur", D.slug)).id).toBe(L);
    await expect(lookupPublicWallet("l_nope", freshPhone(), { me: null, ip: "4.4.4.4", now: DAY1 })).rejects.toMatchObject({ status: 404 });
  });
});
