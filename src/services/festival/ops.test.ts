import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  CASH_PURSE, itemPurse, OpsAdmitSchema, OpsBlockCardSchema, OpsCardHolderSchema, OpsCardTagSchema, OpsChargeSchema, OpsIssueCardSchema, OpsLoadCreditsSchema, OpsRefundSchema, OpsReplaceCardSchema, OpsScanSchema, OpsSellSchema,
  OpsTopupSchema, OpsUseCreditSchema, type Booking, type OpsPermission, type OpsState,
} from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import type { DiscountRule } from "@/lib/discounts/engine";
import { newId, randomCode } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow } from "@/test/fixtures";
import { buildFestivalLines, bumpOpsVersion, ensureEntitlements, resolveOpsContext, type OpsContext } from ".";
import { admit, guestLookup, scanCode } from "./gate";
import { boothBills, eventTransactions } from "./bills";
import { handover, recentActivity } from "./handover";
import { sellAtCounter } from "./sales";
import { opsState } from "./state";
import { festivalStats } from "./stats";

/** A sale input as older devices sent it (no number for a walk-in), past the schema that now refuses it. */
const legacySale = (x: Record<string, unknown>) => x as Parameters<typeof sellAtCounter>[1];
import { blockCard, chargeCard, getCard, issueCard, linkCardHolder, loadCredits, refundEntry, replaceCard, setCardTag, topupCard, useCredit } from "./wallet";

// Day 1 of the demo festival (23-26 Dec 2026, 16:00-23:00 IST), gates open.
const DAY1 = new Date("2026-12-23T18:00:00+05:30");
const DAY2 = new Date("2026-12-24T18:00:00+05:30");
/** The clock is pinned, so a booking made "later" says so (a guest's bookings are read oldest first). */
const LATER = new Date(DAY1.getTime() + 60_000);
vi.setSystemTime(DAY1);
setupTestDb(DAY1);

const L = D.listingId;
const T = D.tickets;
const B = D.booths;
const [S1, S2] = D.sessionIds;
// Food Court 1's menu: Pav Bhaji 120, Veg Momos 100, Paneer Tikka Roll 150, Masala Fries 90, Cold Coffee 80, Water Bottle 20.
const FOOD = { pav: "bi_wc_food1_1", momos: "bi_wc_food1_2", roll: "bi_wc_food1_3", water: "bi_wc_food1_6" };
const CHAI = { chai: "bi_wc_chai_1" };

let owner: OpsContext;
let gate: OpsContext;
let desk: OpsContext;
let stall: OpsContext;

let n = 0;
const key = () => `key-${process.pid}-${++n}-${newId("k")}`.slice(0, 60);
/** A fresh mobile number: every card needs a holder. */
const walkInPhone = () => `97${String(10000000 + ++n).slice(-8)}`;
const uid = () => `CARD${String(++n).padStart(4, "0")}`;
const version = () => repo.listings.opsVersion(L);
const pick = (...p: [string, number][]) => p.map(([ticketTypeId, qty]) => ({ ticketTypeId, qty }));
const cash = (cardId: string) => repo.festival.balances.get(cardId, CASH_PURSE);

/** The refusal a call ends in: `{ status, code, ...extra }`. Fails the test when the call succeeds. */
async function refusal(p: Promise<unknown>): Promise<{ status: number; code: string; [k: string]: unknown }> {
  try {
    await p;
  } catch (e) {
    const err = e as { status?: number; code?: string; extra?: Record<string, unknown> };
    if (!err.status) throw e;
    return { status: err.status, code: err.code!, ...err.extra };
  }
  throw new Error("expected the call to be refused");
}

/** A confirmed online booking (what the buying flow produces after payment). */
async function book(userId: string, tickets: { ticketTypeId: string; qty: number }[], patch: Partial<Booking> = {}, now = DAY1) {
  const listing = (await repo.listings.byId(L))!;
  const tpl = (await repo.templates.byId(listing.templateId))!;
  const lines = await buildFestivalLines(listing, tpl, { tickets }, now, { channel: "online", userId, ignoreOrderLimits: true });
  const total = lines.subtotal;
  return repo.bookings.insert(bookingRow({ userId, listingId: L, cityId: D.cityId, title: "Winter Carnival", items: lines.items, startsAt: lines.startsAt, endsAt: lines.endsAt, createdAt: now.toISOString(), price: { subtotal: total, discount: 0, convenienceFee: 0, gstOnFee: 0, total }, attendee: { name: "Riya", phone: "9811111111", answers: {} }, ...patch }));
}

async function staffCtx(permissions: OpsPermission[], boothIds: string[] | null): Promise<OpsContext> {
  const user = await makeUser();
  await repo.festival.staff.insert({ id: newId("es"), listingId: L, phone: user.phone, userId: user.id, name: "Temp staff", boothIds, permissions, status: "active", createdAt: DAY1.toISOString() });
  return (await resolveOpsContext(user, L))!;
}

/** Issue a free card (optionally to a booking) through the desk, with money on it when asked. */
async function issue(opts: { bookingId?: string; topup?: number; uid?: string; phone?: string } = {}) {
  const input = OpsIssueCardSchema.parse({ uid: opts.uid ?? uid(), boothId: B.desk, bookingId: opts.bookingId ?? null, ...(opts.phone ? { holderPhone: opts.phone } : opts.bookingId ? {} : { holderPhone: walkInPhone() }), topup: opts.topup ? { amount: opts.topup, method: "cash" } : undefined, expectedTotal: opts.topup ?? 0, version: await version(), idempotencyKey: key() });
  return issueCard(desk, input, DAY1);
}
const chargeInput = async (items: [string, number][], expectedTotal: number, extra: Record<string, unknown> = {}) =>
  OpsChargeSchema.parse({ boothId: B.food, items: items.map(([itemId, qty]) => ({ itemId, qty })), expectedTotal, version: await version(), idempotencyKey: key(), ...extra });

beforeAll(async () => {
  await seedFestivalDemo(rootDb());
  owner = (await resolveOpsContext((await repo.users.byId(D.ownerUserId))!, L))!;
  gate = (await resolveOpsContext(await makeUser({ phone: D.staff.gate.phone, name: "Gita" }), L))!;
  desk = (await resolveOpsContext(await makeUser({ phone: D.staff.desk.phone, name: "Dev" }), L))!;
  stall = (await resolveOpsContext(await makeUser({ phone: D.staff.booth.phone, name: "Farah" }), L))!;
});

describe("the product owner's scenario", () => {
  it("online booking → gate → card → counter sale → top-up → F&B → movie", async () => {
    const guest = await makeUser({ name: "Riya Sharma" });
    const pre = await book(guest.id, pick([T.entry[0], 1], [T.movie[0], 1]));
    expect(pre.price.subtotal).toBe(350);

    // Gate: the QR is good for today. Scanning changes nothing.
    const scan = OpsScanSchema.parse({ code: `LOCAL:${pre.code}`, boothId: B.gate });
    const first = await scanCode(gate, scan, DAY1);
    expect(first).toMatchObject({ verdict: "ok", booking: { id: pre.id, code: pre.code, amountDue: 0, entryToday: { sessionId: S1, remaining: 1 } } });
    expect((await scanCode(gate, { code: pre.code.toLowerCase() }, DAY1)).verdict).toBe("ok");
    const entry = first.booking!.entryToday!;

    // Admit, then the same QR says "used".
    const admitInput = OpsAdmitSchema.parse({ entitlementId: entry.id, qty: 1, boothId: B.gate, idempotencyKey: key() });
    const admitted = await admit(gate, admitInput, DAY1);
    expect(admitted).toMatchObject({ verdict: "used", booking: { entryToday: { remaining: 0 } } });
    expect(await admit(gate, admitInput, DAY1)).toEqual(admitted); // a retry admits no one else
    expect((await repo.festival.entitlements.byId(entry.id))!.used).toBe(1);
    expect((await scanCode(gate, scan, DAY1)).verdict).toBe("used");
    expect(await refusal(admit(gate, { ...admitInput, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "not_enough_left", remaining: 0 });
    const admits = await repo.festival.redemptions.listByListing(L, { bookingId: pre.id, kind: "admit" });
    expect(admits).toMatchObject([{ qty: 1, boothId: B.gate, operatorId: gate.user.id, day: "2026-12-23", requestId: admitInput.idempotencyKey }]);

    // Desk: a card linked to the booking, with the Movie Night credit on it.
    const movie = first.booking!.addons.find((a) => a.itemKey === "movie-night")!;
    const CARD = uid();
    const issued = await issueCard(desk, OpsIssueCardSchema.parse({ uid: CARD.toLowerCase(), boothId: B.desk, bookingId: pre.id, loadCredits: [{ entitlementId: movie.id, qty: 1 }], expectedTotal: 0, version: await version(), idempotencyKey: key() }), DAY1);
    expect(issued).toMatchObject({ card: { uid: CARD, userId: guest.id, bookingId: pre.id, holderName: "Riya", status: "active", issuedBy: desk.user.id, issuedBoothId: B.desk }, cash: 0, booking: { id: pre.id } });
    expect(issued.credits).toEqual([{ purse: itemPurse("movie-night", S1), itemKey: "movie-night", label: "Movie Night", sessionId: S1, dayLabel: "Day 1", balance: 1, validToday: true, entry: false }]);
    expect(issued.booking!.addons.find((a) => a.id === movie.id)!.remaining).toBe(0);
    const card = issued.card;

    // Desk: sell DJ on Track to the same guest, for cash, with a note. A new booking for the same account.
    const sold = await sellAtCounter(desk, OpsSellSchema.parse({ boothId: B.desk, bookingId: pre.id, lines: pick([T.dj[0], 1]), method: "cash", expectedTotal: 150, version: await version(), note: "paid cash, friend of the organiser", idempotencyKey: key() }), LATER);
    expect(sold).toMatchObject({ total: 150, card: null, booking: { bookingIds: [pre.id, sold.bookingId] } });
    expect(sold.booking.addons.map((a) => [a.itemKey, a.remaining])).toEqual([["movie-night", 0], ["dj", 1]]);
    const counter = (await repo.bookings.byId(sold.bookingId))!;
    expect(counter).toMatchObject({ userId: guest.id, status: "confirmed", source: "host", paymentMethod: "cash", notes: "paid cash, friend of the organiser", createdBy: desk.user.id, amountDue: 0, code: sold.code });
    expect(counter.price).toEqual({ subtotal: 150, discount: 0, convenienceFee: 0, gstOnFee: 0, total: 150 });
    expect(await repo.payments.listByBooking(counter.id)).toMatchObject([{ provider: "offline", method: "cash", status: "success", amount: 150 }]);
    expect((await repo.bookings.byId(pre.id))!.items).toHaveLength(2); // never appended to

    // Top-up counter: ₹500.
    const topped = await topupCard(desk, CARD, OpsTopupSchema.parse({ amount: 500, method: "upi", boothId: B.topup, idempotencyKey: key() }), DAY1);
    expect(topped.cash).toBe(500);

    // Food court: ₹550 of food on a ₹500 card.
    const order = await chargeInput([[FOOD.roll, 3], [FOOD.momos, 1]], 550);
    expect(await refusal(chargeCard(stall, CARD, order, DAY1))).toMatchObject({ status: 409, code: "insufficient_balance", balance: 500, shortBy: 50 });
    expect(await cash(card.id)).toBe(500);
    expect(await repo.festival.ledger.byRequest(L, order.idempotencyKey)).toEqual([]);
    // A stall can't take the difference itself, whatever the device sends: only a top-up counter adds balance.
    expect(await refusal(chargeCard(stall, CARD, { ...order, topupShortfall: { method: "cash" } } as typeof order, DAY1))).toMatchObject({ status: 409, code: "insufficient_balance", shortBy: 50 });
    expect(await cash(card.id)).toBe(500);
    // The guest adds ₹50 at the top-up counter and comes back: the same order goes through.
    await topupCard(desk, CARD, OpsTopupSchema.parse({ amount: 50, method: "cash", boothId: B.topup, idempotencyKey: key() }), DAY1);
    const paid = await chargeCard(stall, CARD, order, DAY1);
    expect(paid).not.toHaveProperty("topup");
    expect(paid.entry).toMatchObject({ type: "charge", purse: CASH_PURSE, amount: -550, balanceAfter: 0, collected: 0, method: null, boothId: B.food, operatorId: stall.user.id, day: "2026-12-23", requestId: order.idempotencyKey });
    expect(paid.entry.items).toEqual([{ itemId: FOOD.roll, name: "Paneer Tikka Roll", qty: 3, unitPrice: 150 }, { itemId: FOOD.momos, name: "Veg Momos", qty: 1, unitPrice: 100 }]);
    expect(paid.card.cash).toBe(0);
    expect(await cash(card.id)).toBe(0);
    // A retry of that request charges nothing more.
    expect(await chargeCard(stall, CARD, order, DAY1)).toEqual(paid);
    expect((await repo.festival.ledger.byRequest(L, order.idempotencyKey)).map((r) => r.type)).toEqual(["charge"]);
    expect(await cash(card.id)).toBe(0);

    // The movie credit is not money: an F&B charge can never spend it.
    expect(paid.card.credits.map((c) => [c.itemKey, c.balance])).toEqual([["movie-night", 1]]);
    expect(await refusal(chargeCard(stall, CARD, await chargeInput([[FOOD.water, 1]], 20), DAY1))).toMatchObject({ code: "insufficient_balance", balance: 0, shortBy: 20 });
    expect(await repo.festival.balances.get(card.id, itemPurse("movie-night", S1))).toBe(1);

    // Movie hall takes the credit; a second tap has nothing to take. The go-kart track never could.
    expect(await refusal(useCredit(stall, CARD, OpsUseCreditSchema.parse({ boothId: B.kart, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 409, code: "no_credit", available: 0 });
    const use = OpsUseCreditSchema.parse({ boothId: B.movie, idempotencyKey: key() });
    const watched = await useCredit(stall, CARD, use, DAY1);
    expect(watched.credits).toEqual([]);
    expect(watched.recent[0]).toMatchObject({ type: "credit_use", purse: itemPurse("movie-night", S1), amount: -1, balanceAfter: 0, boothId: B.movie, boothName: "Movie Hall", operatorName: "Food & activities (demo)" });
    expect(await useCredit(stall, CARD, use, DAY1)).toEqual(watched); // retry: same answer, nothing more taken
    expect(await refusal(useCredit(stall, CARD, OpsUseCreditSchema.parse({ boothId: B.movie, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 409, code: "no_credit" });
    expect(watched.cash).toBe(0);

    // What each operator hands over for the day.
    const sheet = await handover(owner, "2026-12-23", DAY1);
    expect(sheet.find((r) => r.operatorId === desk.user.id && r.boothId === B.desk)).toMatchObject({ cash: 150, upi: 0, counterSales: 150, count: 1, boothName: "Box Office" });
    expect(sheet.find((r) => r.operatorId === desk.user.id && r.boothId === B.topup)).toMatchObject({ cash: 50, upi: 500, counterSales: 0, count: 2 });
    // A stall takes no money, so it has nothing to hand over.
    expect(sheet.find((r) => r.operatorId === stall.user.id)).toBeUndefined();
    // Without `stats` an operator sees only their own rows.
    const own = await handover(stall, undefined, DAY1);
    expect(own.every((r) => r.operatorId === stall.user.id)).toBe(true);

    // Recent activity for the food court, newest first.
    const feed = await recentActivity(stall, { boothId: B.food, limit: 5 });
    expect(feed[0]).toMatchObject({ kind: "charge", amount: -550, cardUid: CARD, boothName: "Food Court 1", bookingCode: pre.code });
    expect(feed[0].summary).toContain("3 × Paneer Tikka Roll");
    // The ₹50 was taken at the top-up counter, not here.
    expect(feed.some((r) => r.kind === "topup")).toBe(false);
    expect((await recentActivity(desk, {})).map((r) => r.kind)).toEqual(expect.arrayContaining(["sale", "card_issued", "topup", "credit_load"]));
    expect(await refusal(recentActivity(gate, { boothId: B.food }))).toMatchObject({ status: 403 });
  });
});

describe("state", () => {
  it("shows an operator their booths, menus, counter prices and the current version", async () => {
    const s = await opsState(stall, DAY1);
    expect(s).toMatchObject({ version: await version(), todaySessionId: S1, listing: { id: L, title: "Winter Carnival", venueName: "Carnival Grounds" }, wallet: { enabled: true, cardFee: 0 } });
    expect(s.me).toEqual({ userId: stall.user.id, name: "Food & activities (demo)", isManager: false, permissions: ["charge", "menu", "lookup"], boothIds: [B.food, B.chai, B.movie, B.kart] });
    expect(s.booths.map((b) => [b.id, b.items.length])).toEqual([[B.food, 6], [B.chai, 3], [B.movie, 0], [B.kart, 0]]);
    expect(s.sessions.map((x) => [x.id, x.day])).toEqual(D.sessionIds.map((id, i) => [id, `2026-12-${23 + i}`]));
    // Counter prices, today and later days only, with counter-only items and just the pass tier on sale.
    expect(s.saleItems.find((i) => i.ticketTypeId === T.entry[0])).toMatchObject({ kind: "entry", itemKey: "entry", name: "Entry", sessionId: S1, price: 150 });
    expect(s.saleItems.find((i) => i.ticketTypeId === T.kart[0])).toMatchObject({ kind: "addon", price: 200 });
    expect(s.saleItems.filter((i) => i.kind === "pass").map((i) => i.ticketTypeId)).toEqual([T.passTier1]);
    const tomorrow = await opsState(owner, DAY2);
    expect(tomorrow.todaySessionId).toBe(S2);
    expect(tomorrow.saleItems.some((i) => i.sessionId === S1)).toBe(false);
    expect(tomorrow.me).toMatchObject({ isManager: true, boothIds: null });
    expect(tomorrow.booths).toHaveLength(7);
    // Switched-off booths and items disappear.
    await repo.festival.boothItems.update(CHAI.chai, { active: false });
    await repo.festival.booths.update(B.kart, { active: false });
    expect((await opsState(stall, DAY1)).booths.map((b) => [b.id, b.items.length])).toEqual([[B.food, 6], [B.chai, 2], [B.movie, 0]]);
    await repo.festival.boothItems.update(CHAI.chai, { active: true });
    await repo.festival.booths.update(B.kart, { active: true });
  });
});

describe("gate", () => {
  it("verdicts: not this event, cancelled, unpaid hold, no entry today", async () => {
    const u = await makeUser();
    expect(await scanCode(gate, { code: "LOCAL:LCLNOPE22" }, DAY1)).toEqual({ verdict: "invalid", message: "No booking with that ID for this event", booking: null });
    const elsewhere = await repo.bookings.insert(bookingRow({ userId: u.id }));
    expect((await scanCode(gate, { code: elsewhere.code }, DAY1)).booking).toBeNull();
    const cancelled = await book(u.id, pick([T.entry[0], 1]), { status: "cancelled" });
    expect(await scanCode(gate, { code: cancelled.code }, DAY1)).toMatchObject({ verdict: "invalid", message: "This booking was cancelled", booking: { status: "cancelled" } });
    const held = await book(u.id, pick([T.entry[0], 1]), { status: "held" });
    expect((await scanCode(gate, { code: held.code }, DAY1)).verdict).toBe("invalid");
    const day2 = await book((await makeUser()).id, pick([T.entry[1], 2]));
    const r = await scanCode(gate, { code: day2.code }, DAY1);
    expect(r).toMatchObject({ verdict: "no_entry_today", booking: { entryToday: null } });
    expect(r.message).toContain("Day 2");
    expect((await scanCode(gate, { code: day2.code }, DAY2)).verdict).toBe("ok");
    // Admitting a Day 2 entry on Day 1 is refused; an add-on is never an admission.
    const [ent] = await ensureEntitlements(day2.id);
    expect(await refusal(admit(gate, { entitlementId: ent.id, qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "not_valid_today" });
    expect((await repo.festival.entitlements.byId(ent.id))!.used).toBe(0);
  });

  it("admits part of a group, never more than are left, even at once", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.entry[0], 4]));
    const e = (await scanCode(gate, { code: b.code }, DAY1)).booking!.entryToday!;
    expect(await admit(gate, { entitlementId: e.id, qty: 1, boothId: B.gate, idempotencyKey: key() }, DAY1)).toMatchObject({ verdict: "ok", booking: { entryToday: { remaining: 3 } } });
    expect(await refusal(admit(gate, { entitlementId: e.id, qty: 4, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "not_enough_left", remaining: 3 });
    // Two gates, two people each, three places: exactly one goes through.
    const results = await Promise.allSettled([1, 2].map(() => admit(owner, { entitlementId: e.id, qty: 2, boothId: B.gate, idempotencyKey: key() }, DAY1)));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await repo.festival.entitlements.byId(e.id))!.used).toBe(3);
    expect((await repo.festival.redemptions.listByListing(L, { entitlementId: e.id })).reduce((s, r) => s + r.qty, 0)).toBe(3);
  });

  it("refuses to admit while the booking has money due, and the scan says so", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.entry[0], 2]), { amountDue: 200, paymentMethod: "cash" });
    const r = await scanCode(gate, { code: b.code }, DAY1);
    expect(r).toMatchObject({ verdict: "invalid", booking: { amountDue: 200, entryToday: { remaining: 2 } } });
    expect(r.message).toContain("₹200");
    expect(await refusal(admit(owner, { entitlementId: r.booking!.entryToday!.id, qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "payment_due", amountDue: 200 });
    expect((await repo.festival.entitlements.byId(r.booking!.entryToday!.id))!.used).toBe(0);
    await repo.bookings.update(b.id, { amountDue: 0 });
    expect((await scanCode(gate, { code: b.code }, DAY1)).verdict).toBe("ok");
  });

  it("a season-pass holder is admitted on each day and can load the pass credits", async () => {
    const u = await makeUser();
    const pass = await book(u.id, pick([T.passTier1, 1]));
    for (const [now, session] of [[DAY1, S1], [DAY2, S2]] as const) {
      const r = await scanCode(gate, { code: pass.code }, now);
      expect(r).toMatchObject({ verdict: "ok", booking: { entryToday: { sessionId: session, source: "pass", remaining: 1 } } });
      expect((await admit(gate, { entitlementId: r.booking!.entryToday!.id, qty: 1, boothId: B.gate, idempotencyKey: key() }, now)).verdict).toBe("used");
      expect((await scanCode(gate, { code: pass.code }, now)).verdict).toBe("used");
    }
    const view = await guestLookup(desk, pass.id, DAY1);
    expect(view.addons.map((a) => [a.itemKey, a.sessionId, a.remaining])).toEqual([["go-karting", null, 1], ["movie-night", null, 1]]);
    const card = await issue({ bookingId: pass.id });
    const loaded = await loadCredits(desk, card.card.uid, OpsLoadCreditsSchema.parse({ credits: view.addons.map((a) => ({ entitlementId: a.id, qty: 1 })), boothId: B.desk, idempotencyKey: key() }), DAY1);
    expect(loaded.credits.map((c) => [c.purse, c.label, c.dayLabel, c.balance, c.validToday])).toEqual([["item:go-karting", "Go-Karting ride", null, 1, true], ["item:movie-night", "Movie Night", null, 1, true]]);
    // An undated credit works on any day of the event.
    expect((await useCredit(stall, card.card.uid, { boothId: B.kart, qty: 1, idempotencyKey: key() }, DAY2)).credits.map((c) => c.itemKey)).toEqual(["movie-night"]);
  });

  it("finds the guest by any form of the booking ID or by mobile number; several guests for a number are listed, not guessed", async () => {
    const u = await makeUser({ name: "Asha" });
    const code = "LCL" + randomCode(6);
    const b = await book(u.id, pick([T.entry[0], 2]), { id: "bk_" + code, code, attendee: { name: "Asha", phone: u.phone, answers: {} } });
    for (const typed of [code.toLowerCase(), `LOCAL:${code}`, `bk-${code}`, `bk_${code}`, `https://tonite.in/book/done/bk-${code}`, `HTTPS://STAGING.TONITE.IN/ME/BOOKINGS/BK-${code}/`])
      expect(await scanCode(gate, OpsScanSchema.parse({ code: typed }), DAY1), typed).toMatchObject({ verdict: "ok", booking: { id: b.id } });
    // Their number, typed any way: one guest, scanned as if their ticket was.
    for (const typed of [u.phone, `+91 ${u.phone.slice(0, 5)} ${u.phone.slice(5)}`, `0${u.phone}`])
      expect(await scanCode(gate, OpsScanSchema.parse({ code: typed }), DAY1), typed).toMatchObject({ verdict: "ok", booking: { id: b.id, entryToday: { remaining: 2 } } });

    // A friend booked for the same number: two guests. Listed with nothing chosen; the gate scans the chosen one's ID.
    const friend = await makeUser();
    const forThem = await book(friend.id, pick([T.entry[0], 1]), { attendee: { name: "Asha's friend", phone: u.phone, answers: {} } });
    const two = await scanCode(gate, { code: u.phone }, DAY1);
    expect(two).toMatchObject({ verdict: "invalid", booking: null, message: `2 guests booked with ${u.phone}: pick one` });
    expect(two.choices!.map((g) => g.id).sort()).toEqual([b.id, forThem.id].sort());
    const chosen = two.choices!.find((g) => g.id === forThem.id)!;
    expect(await scanCode(gate, { code: chosen.code }, DAY1)).toMatchObject({ verdict: "ok", booking: { id: forThem.id, name: "Asha's friend" } });
    // Scanning by number never admits or uses anything.
    expect((await repo.festival.entitlements.byBooking(b.id)).every((e) => e.used === 0)).toBe(true);

    // A cancelled booking doesn't count for the number; a number nobody booked with; text that is neither.
    const gone = await makeUser();
    await book(gone.id, pick([T.entry[0], 1]), { status: "cancelled", attendee: { name: "Gone", phone: gone.phone, answers: {} } });
    expect(await scanCode(gate, { code: gone.phone }, DAY1)).toEqual({ verdict: "invalid", message: `No booking for ${gone.phone} at this event`, booking: null });
    expect(await scanCode(gate, { code: "6123400017" }, DAY1)).toEqual({ verdict: "invalid", message: "No booking for 6123400017 at this event", booking: null });
    expect(await refusal(scanCode(gate, { code: "hello there" }, DAY1))).toMatchObject({ status: 400, code: "bad_request" });
    expect(await refusal(scanCode(gate, { code: `https://evil.example/${code}` }, DAY1))).toMatchObject({ status: 400 });
  });

  it("needs the scan permission and an assigned booth", async () => {
    expect(await refusal(scanCode(stall, { code: "LCLAAAAAA" }, DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(scanCode(gate, { code: "LCLAAAAAA", boothId: B.desk }, DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(admit(stall, { entitlementId: "x", qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(guestLookup(await staffCtx(["sell"], null), "bk_x", DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(guestLookup(gate, "bk_nope", DAY1))).toMatchObject({ status: 404 });
  });
});

describe("cards", () => {
  it("issue: a retry issues once; a second card with that number is refused; lookups", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.entry[0], 1]));
    const input = OpsIssueCardSchema.parse({ uid: " ab-12 cd ", boothId: B.desk, bookingId: b.id, topup: { amount: 300, method: "cash" }, expectedTotal: 300, version: await version(), idempotencyKey: key() });
    expect(input.uid).toBe("AB12CD");
    const a = await issueCard(desk, input, DAY1);
    expect(a).toMatchObject({ cash: 300, card: { uid: "AB12CD", holderPhone: "9811111111" } });
    expect(await issueCard(desk, input, DAY1)).toEqual(a);
    expect(await repo.festival.ledger.byRequest(L, input.idempotencyKey)).toMatchObject([{ type: "topup", amount: 300, collected: 300, method: "cash", boothId: B.desk }]);
    expect(await refusal(issueCard(desk, { ...input, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "card_exists" });
    expect(await cash(a.card.id)).toBe(300);
    expect((await repo.festival.opsEvents.listByListing(L, { kind: "card_issued", cardId: a.card.id }))).toHaveLength(1);

    expect((await getCard(stall, "AB12CD", DAY1)).cash).toBe(300);
    expect(await refusal(getCard(stall, "NOPE9999", DAY1))).toMatchObject({ status: 404, code: "card_not_found" });
    expect(await refusal(getCard(await staffCtx(["sell", "stats"], null), "AB12CD", DAY1))).toMatchObject({ status: 403 });
    // The total the device showed must be what is collected.
    expect(await refusal(issueCard(desk, OpsIssueCardSchema.parse({ uid: uid(), topup: { amount: 300, method: "cash" }, expectedTotal: 0, version: await version(), idempotencyKey: key() }), DAY1))).toMatchObject({ status: 409, code: "stale_catalog" });
    expect(await refusal(issueCard(stall, OpsIssueCardSchema.parse({ uid: uid(), expectedTotal: 0, version: 0, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(issueCard(desk, OpsIssueCardSchema.parse({ uid: uid(), boothId: B.food, expectedTotal: 0, version: 0, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403 });
  });

  it("a stall sees a card's history only at its own booths; card counters and every-booth staff see all of it", async () => {
    // AB12CD was issued with a ₹300 top-up at the help desk (above).
    const desks = (await getCard(desk, "AB12CD", DAY1)).recent;
    expect(desks.map((r) => r.boothId)).toContain(B.desk);
    expect((await getCard(owner, "AB12CD", DAY1)).recent).toHaveLength(desks.length);
    const atStall = await getCard(stall, "AB12CD", DAY1);
    expect(atStall.cash).toBe(300); // the balance is still shown, to bill against
    expect(atStall.recent.filter((r) => r.boothId !== null && !([B.food, B.chai, B.movie, B.kart] as string[]).includes(r.boothId))).toEqual([]);
    expect(atStall.recent.some((r) => r.boothId === B.desk)).toBe(false);
    expect((await getCard(await staffCtx(["charge", "lookup"], null), "AB12CD", DAY1)).recent).toHaveLength(desks.length);
  });

  it("two desks issuing the same card number at once: one card", async () => {
    const CARD = uid();
    const make = async () => OpsIssueCardSchema.parse({ uid: CARD, holderPhone: "9700000001", topup: { amount: 100, method: "cash" }, expectedTotal: 100, version: await version(), idempotencyKey: key() });
    const results = await Promise.allSettled([issueCard(owner, await make(), DAY1), issueCard(owner, await make(), DAY1)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ status: 409, code: "card_exists" });
    expect(await cash((await repo.festival.cards.byUid(L, CARD))!.id)).toBe(100);
  });

  it("a card fee is collected once, by the chosen method, and needs a fresh version", async () => {
    const listing = (await repo.listings.byId(L))!;
    await repo.listings.setFestival(L, { enabled: true, wallet: { ...listing.festival!.wallet, cardFee: 50 } });
    const stale = await version();
    const v = await bumpOpsVersion(L);
    const ctx = (await resolveOpsContext(desk.user, L))!;
    try {
      expect(await refusal(issueCard(ctx, OpsIssueCardSchema.parse({ uid: uid(), expectedTotal: 50, version: v, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 400, code: "fee_method_required" });
      expect(await refusal(issueCard(ctx, OpsIssueCardSchema.parse({ uid: uid(), feeMethod: "cash", expectedTotal: 50, version: stale, idempotencyKey: key() }), DAY1))).toMatchObject({ code: "stale_catalog", state: { version: v, wallet: { cardFee: 50 } } });
      expect(await refusal(issueCard(ctx, OpsIssueCardSchema.parse({ uid: uid(), feeMethod: "cash", expectedTotal: 0, version: v, idempotencyKey: key() }), DAY1))).toMatchObject({ code: "stale_catalog" });
      const input = OpsIssueCardSchema.parse({ uid: uid(), boothId: B.desk, holderPhone: walkInPhone(), feeMethod: "upi", topup: { amount: 200, method: "cash" }, expectedTotal: 250, version: v, idempotencyKey: key() });
      const view = await issueCard(ctx, input, DAY1);
      expect(view.cash).toBe(200);
      expect((await repo.festival.ledger.byRequest(L, input.idempotencyKey)).map((r) => [r.type, r.amount, r.collected, r.method, r.balanceAfter])).toEqual([["card_fee", 0, 50, "upi", 0], ["topup", 200, 200, "cash", 200]]);
      const sheet = await handover(owner, undefined, DAY1);
      expect(sheet.find((r) => r.operatorId === desk.user.id && r.boothId === B.desk)).toMatchObject({ upi: 50 });
      // A waived fee collects nothing.
      const free = OpsIssueCardSchema.parse({ uid: uid(), holderPhone: walkInPhone(), feeMethod: "complimentary", expectedTotal: 0, version: v, idempotencyKey: key() });
      await issueCard(ctx, free, DAY1);
      expect(await repo.festival.ledger.byRequest(L, free.idempotencyKey)).toMatchObject([{ type: "card_fee", collected: 0, method: "complimentary" }]);
    } finally {
      await repo.listings.setFestival(L, listing.festival!);
      await bumpOpsVersion(L);
    }
  });

  it("part cash, part UPI: both amounts are kept, and the handover counts each under its own method", async () => {
    const teller = await staffCtx(["issue_card", "topup", "sell", "lookup"], null);
    const { card } = await issue();
    const top = OpsTopupSchema.parse({ amount: 150, method: "split", cashPart: 100, boothId: B.topup, idempotencyKey: key() });
    const view = await topupCard(teller, card.uid, top, DAY1);
    expect(view.cash).toBe(150);
    expect(view.recent[0]).toMatchObject({ collected: 150, method: "split", cashPart: 100 });
    for (const bad of [{}, { cashPart: 0 }, { cashPart: 150 }, { cashPart: 151 }]) {
      const parsed = OpsTopupSchema.safeParse({ amount: 150, method: "split", ...bad, boothId: B.topup, idempotencyKey: key() });
      if (parsed.success) expect(await refusal(topupCard(teller, card.uid, parsed.data, DAY1))).toMatchObject({ status: 400 });
    }
    expect(await cash(card.id)).toBe(150);

    // A sale of ₹300 at the counter.
    const sale = await sellAtCounter(teller, OpsSellSchema.parse({ boothId: B.desk, customer: { name: "Half Half", phone: walkInPhone() }, lines: pick([T.entry[0], 2]), method: "split", cashPart: 120.5, expectedTotal: 300, version: await version(), idempotencyKey: key() }), DAY1);
    expect(sale.booking.id).toBeTruthy();
    expect((await repo.payments.listByBooking(sale.booking.id)).map((p) => [p.method, p.amount]).sort()).toEqual([["cash", 120.5], ["upi", 179.5]]);

    const rows = (await handover(owner, undefined, DAY1)).filter((r) => r.operatorId === teller.user.id);
    expect(rows.find((r) => r.boothId === B.topup)).toMatchObject({ cash: 100, upi: 50, card: 0 });
    expect(rows.find((r) => r.boothId === B.desk)).toMatchObject({ cash: 120.5, upi: 179.5, card: 0 });
    expect(JSON.stringify((await festivalStats(L, {}, DAY1)))).not.toContain('"method":"split"');
  });

  it("a card fee and top-up paid part cash, part UPI: one cash figure covers both", async () => {
    const listing = (await repo.listings.byId(L))!;
    await repo.listings.setFestival(L, { enabled: true, wallet: { ...listing.festival!.wallet, cardFee: 50 } });
    const v = await bumpOpsVersion(L);
    const teller = await staffCtx(["issue_card", "topup", "lookup"], null);
    try {
      const go = async (cashPart: number) => {
        const input = OpsIssueCardSchema.parse({ uid: uid(), boothId: B.desk, holderPhone: walkInPhone(), feeMethod: "split", topup: { amount: 200, method: "split" }, cashPart, expectedTotal: 250, version: v, idempotencyKey: key() });
        expect((await issueCard(teller, input, DAY1)).cash).toBe(200);
      };
      await go(100);
      await go(30);
      expect((await handover(owner, undefined, DAY1)).find((r) => r.operatorId === teller.user.id)).toMatchObject({ cash: 130, upi: 370 });
    } finally {
      await repo.listings.setFestival(L, listing.festival!);
      await bumpOpsVersion(L);
    }
  });

  it("top-up: retry adds once; limits; complimentary needs its own permission", async () => {
    const { card } = await issue();
    const input = OpsTopupSchema.parse({ amount: 250.5, method: "card", boothId: B.topup, note: "  swiped  ", idempotencyKey: key() });
    const a = await topupCard(desk, card.uid, input, DAY1);
    expect(a.cash).toBe(250.5);
    expect(await topupCard(desk, card.uid, input, DAY1)).toEqual(a);
    expect(await cash(card.id)).toBe(250.5);
    expect(a.recent[0]).toMatchObject({ type: "topup", amount: 250.5, collected: 250.5, method: "card", note: "swiped", boothId: B.topup, balanceAfter: 250.5, day: "2026-12-23", boothName: "Recharge Counter" });
    // The same key can't be reused for a different kind of action.
    expect(await refusal(useCredit(owner, card.uid, { boothId: B.movie, qty: 1, idempotencyKey: input.idempotencyKey }, DAY1))).toMatchObject({ status: 409, code: "idempotency_mismatch" });

    // Complimentary: nothing collected, and only with `comp_topup`.
    const noComp = await staffCtx(["topup", "lookup"], [B.topup]);
    expect(await refusal(topupCard(noComp, card.uid, OpsTopupSchema.parse({ amount: 100, method: "complimentary", boothId: B.topup, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403, code: "forbidden" });
    expect(await cash(card.id)).toBe(250.5);
    expect((await topupCard(noComp, card.uid, OpsTopupSchema.parse({ amount: 100, method: "cash", boothId: B.topup, idempotencyKey: key() }), DAY1)).cash).toBe(350.5);
    const comp = await topupCard(desk, card.uid, OpsTopupSchema.parse({ amount: 100, method: "complimentary", boothId: B.topup, note: "sponsor guest", idempotencyKey: key() }), DAY1);
    expect(comp.recent[0]).toMatchObject({ type: "comp_topup", amount: 100, collected: 0, method: "complimentary", note: "sponsor guest", balanceAfter: 450.5 });
    // Not their booth, or not their job.
    expect(await refusal(topupCard(noComp, card.uid, OpsTopupSchema.parse({ amount: 100, method: "cash", boothId: B.desk, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(topupCard(stall, card.uid, OpsTopupSchema.parse({ amount: 100, method: "cash", idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403 });

    // Wallet limits (demo: min 0, max top-up 10,000, max balance 50,000).
    const listing = (await repo.listings.byId(L))!;
    await repo.listings.setFestival(L, { enabled: true, wallet: { ...listing.festival!.wallet, minTopup: 50, maxTopup: 1000, maxBalance: 1200 } });
    try {
      const t = (amount: number) => refusal(topupCard(desk, card.uid, OpsTopupSchema.parse({ amount, method: "cash", boothId: B.topup, idempotencyKey: key() }), DAY1));
      expect(await t(20)).toMatchObject({ status: 400, code: "topup_too_small", minTopup: 50 });
      expect(await t(1001)).toMatchObject({ status: 400, code: "topup_too_large", maxTopup: 1000 });
      expect(await t(800)).toMatchObject({ status: 409, code: "max_balance", balance: 450.5, maxBalance: 1200, room: 749.5 });
      expect(await cash(card.id)).toBe(450.5);
      expect((await topupCard(desk, card.uid, OpsTopupSchema.parse({ amount: 749.5, method: "cash", boothId: B.topup, idempotencyKey: key() }), DAY1)).cash).toBe(1200);
    } finally {
      await repo.listings.setFestival(L, listing.festival!);
    }
  });

  it("charge: a retry charges once and answers the same", async () => {
    const { card } = await issue({ topup: 1000 });
    const input = await chargeInput([[FOOD.pav, 2], [FOOD.water, 1], [FOOD.pav, 1]], 380, { note: "table 4" });
    const a = await chargeCard(stall, card.uid, input, DAY1);
    expect(a).toMatchObject({ entry: { amount: -380, balanceAfter: 620, note: "table 4" }, card: { cash: 620 } });
    expect(a.entry.items).toEqual([{ itemId: FOOD.pav, name: "Pav Bhaji", qty: 3, unitPrice: 120 }, { itemId: FOOD.water, name: "Water Bottle", qty: 1, unitPrice: 20 }]);
    expect(await chargeCard(stall, card.uid, input, DAY1)).toEqual(a);
    expect(await cash(card.id)).toBe(620);
    expect(await repo.festival.ledger.byRequest(L, input.idempotencyKey)).toHaveLength(1);
  });

  it("charge: stale prices change nothing and hand back the fresh state", async () => {
    const { card } = await issue({ topup: 1000 });
    const rows = async () => (await repo.festival.ledger.listByCard(card.id, 50)).length;
    const before = await rows();
    // The device priced Pav Bhaji at 120; the organiser just made it 130.
    const old = await chargeInput([[FOOD.pav, 1]], 120);
    await repo.festival.boothItems.update(FOOD.pav, { price: 130 });
    const v = await bumpOpsVersion(L);
    const r = await refusal(chargeCard(stall, card.uid, old, DAY1));
    expect(r).toMatchObject({ status: 409, code: "stale_catalog" });
    const state = r.state as OpsState;
    expect(state.version).toBe(v);
    expect(state.booths.find((b) => b.id === B.food)!.items.find((i) => i.id === FOOD.pav)!.price).toBe(130);
    expect(state.me.userId).toBe(stall.user.id);
    // Right version, wrong total (and the other way round): still nothing.
    expect(await refusal(chargeCard(stall, card.uid, { ...old, version: v, idempotencyKey: key() }, DAY1))).toMatchObject({ code: "stale_catalog" });
    // Only the version moved (some other price changed): the operator still reconfirms.
    const same = await chargeInput([[FOOD.water, 1]], 20);
    const v2 = await bumpOpsVersion(L);
    expect(await refusal(chargeCard(stall, card.uid, same, DAY1))).toMatchObject({ code: "stale_catalog", state: { version: v2 } });
    // An item taken off the menu.
    const gone = await chargeInput([[FOOD.momos, 1]], 100);
    await repo.festival.boothItems.update(FOOD.momos, { active: false });
    expect(await refusal(chargeCard(stall, card.uid, gone, DAY1))).toMatchObject({ code: "stale_catalog" });
    await repo.festival.boothItems.update(FOOD.momos, { active: true });
    expect(await cash(card.id)).toBe(1000);
    expect(await rows()).toBe(before);
    expect(await repo.festival.opsRequests.get(L, old.idempotencyKey)).toBeNull();
    // With the new state the same request id goes through at the new price.
    expect((await chargeCard(stall, card.uid, { ...old, version: v2, expectedTotal: 130 }, DAY1)).card.cash).toBe(870);
    await repo.festival.boothItems.update(FOOD.pav, { price: 120 });
    await bumpOpsVersion(L);
  });

  it("charge: only at an F&B booth the operator works, menu items of that booth, typed amounts where allowed", async () => {
    const { card } = await issue({ topup: 500 });
    const v = await version();
    const at = (boothId: string, extra: Record<string, unknown>, expectedTotal: number) => OpsChargeSchema.parse({ boothId, expectedTotal, version: v, idempotencyKey: key(), ...extra });
    // Activity, desk and gate booths don't take money.
    expect(await refusal(chargeCard(stall, card.uid, at(B.movie, { customAmount: 50 }, 50), DAY1))).toMatchObject({ status: 409, code: "wrong_booth" });
    expect(await refusal(chargeCard(owner, card.uid, at(B.desk, { customAmount: 50 }, 50), DAY1))).toMatchObject({ status: 409, code: "wrong_booth" });
    // Not assigned to the booth; no charge permission at all.
    const chaiOnly = await staffCtx(["charge"], [B.chai]);
    expect(await refusal(chargeCard(chaiOnly, card.uid, at(B.food, { items: [{ itemId: FOOD.water, qty: 1 }] }, 20), DAY1))).toMatchObject({ status: 403, code: "forbidden" });
    expect(await refusal(chargeCard(desk, card.uid, at(B.food, { items: [{ itemId: FOOD.water, qty: 1 }] }, 20), DAY1))).toMatchObject({ status: 403 });
    // Another booth's item; a typed amount where the booth doesn't allow it; nothing at all.
    expect(await refusal(chargeCard(stall, card.uid, at(B.food, { items: [{ itemId: CHAI.chai, qty: 1 }] }, 20), DAY1))).toMatchObject({ status: 400 });
    expect(await refusal(chargeCard(stall, card.uid, at(B.food, { customAmount: 75 }, 75), DAY1))).toMatchObject({ status: 400, code: "custom_amount_not_allowed" });
    expect(await refusal(chargeCard(stall, card.uid, at(B.chai, {}, 75), DAY1))).toMatchObject({ status: 400 });
    expect(await cash(card.id)).toBe(500);
    // The chai stall takes typed amounts, alone or on top of menu items.
    const typed = await chargeCard(chaiOnly, card.uid, at(B.chai, { customAmount: 75 }, 75), DAY1);
    expect(typed.entry).toMatchObject({ amount: -75, balanceAfter: 425, items: [{ itemId: null, name: "Custom amount", qty: 1, unitPrice: 75 }] });
    expect((await chargeCard(chaiOnly, card.uid, at(B.chai, { items: [{ itemId: CHAI.chai, qty: 2 }], customAmount: 10 }, 50), DAY1)).card.cash).toBe(375);
    expect(await refusal(chargeCard(chaiOnly, card.uid, at(B.chai, { customAmount: 75 }, 70), DAY1))).toMatchObject({ code: "stale_catalog" });
  });

  it("parallel charges on one card never overdraw it", async () => {
    const { card } = await issue({ topup: 500 });
    const inputs = await Promise.all(Array.from({ length: 8 }, () => chargeInput([[FOOD.pav, 1]], 120)));
    const results = await Promise.allSettled(inputs.map((i) => chargeCard(stall, card.uid, i, DAY1)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "insufficient_balance" });
    expect(await cash(card.id)).toBe(20);
    const ledger = await repo.festival.ledger.listByCard(card.id, 50);
    expect(ledger.filter((l) => l.type === "charge")).toHaveLength(4);
    expect(Math.min(...ledger.map((l) => l.balanceAfter))).toBe(20);
    expect(ledger.reduce((s, l) => s + l.amount, 0)).toBe(20);
  });

  it("use-credit: activity booths only; today's dated credit first, then the undated one, then bought with the card's money", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.passTier1, 1], [T.movie[0], 1], [T.movie[1], 1]));
    const { card } = await issue({ bookingId: b.id, topup: 300 });
    const addons = (await guestLookup(desk, b.id, DAY1)).addons;
    await loadCredits(desk, card.uid, { credits: addons.map((a) => ({ entitlementId: a.id, qty: 1 })), idempotencyKey: key() }, DAY1);
    const purses = async () => Object.fromEntries((await repo.festival.balances.listByCard(card.id)).map((x) => [x.purse, x.balance]));
    expect(await purses()).toEqual({ cash: 300, [itemPurse("movie-night", S1)]: 1, [itemPurse("movie-night", S2)]: 1, "item:movie-night": 1, "item:go-karting": 1 });
    const view = await getCard(stall, card.uid, DAY1);
    expect(view.credits.map((c) => [c.purse, c.validToday])).toEqual([[itemPurse("movie-night", S1), true], [itemPurse("movie-night", S2), false], ["item:go-karting", true], ["item:movie-night", true]]);

    expect(await refusal(useCredit(stall, card.uid, { boothId: B.food, qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "wrong_booth" });
    expect(await refusal(useCredit(desk, card.uid, { boothId: B.movie, qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 403 });
    // Four wanted, two usable today (Day 2's credit is for tomorrow), and ₹500 for the other two is more than the card holds: nothing is taken.
    expect(await refusal(useCredit(stall, card.uid, { boothId: B.movie, qty: 4, idempotencyKey: key() }, DAY1))).toMatchObject({ code: "no_credit", available: 2, toBuy: 2, unitPrice: 250, amount: 500, balance: 300, shortBy: 200 });
    expect(await purses()).toMatchObject({ cash: 300, [itemPurse("movie-night", S1)]: 1, "item:movie-night": 1 });
    // Three: today's credit, then the pass credit, then one Movie Night bought at counter price from the card's money.
    const three = { boothId: B.movie, qty: 3, idempotencyKey: key() };
    const used = await useCredit(stall, card.uid, three, DAY1);
    expect(used.bought).toEqual({ qty: 1, unitPrice: 250, amount: 250 });
    expect(used.cash).toBe(50);
    expect(await purses()).toMatchObject({ cash: 50, [itemPurse("movie-night", S1)]: 0, [itemPurse("movie-night", S2)]: 1, "item:movie-night": 0, "item:go-karting": 1 });
    const rows = await repo.festival.ledger.byRequest(L, three.idempotencyKey);
    expect(rows.map((r) => [r.type, r.purse, r.amount])).toEqual([
      ["credit_use", itemPurse("movie-night", S1), -1],
      ["credit_use", "item:movie-night", -1],
      ["charge", "cash", -250],
      ["credit_load", itemPurse("movie-night", S1), 1],
      ["credit_use", itemPurse("movie-night", S1), -1],
    ]);
    expect(rows[2]).toMatchObject({ boothId: B.movie, items: [{ itemId: null, name: "Movie Night", qty: 1, unitPrice: 250 }] });
    expect(rows[3].refId).toBe(rows[2].id);
    expect(await useCredit(stall, card.uid, three, DAY1)).toEqual(used); // retry: same answer, nothing more charged
    expect(await cash(card.id)).toBe(50);
    // ₹50 left can't buy another.
    expect(await refusal(useCredit(stall, card.uid, { boothId: B.movie, qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject({ code: "no_credit", available: 0, shortBy: 200 });
    // Day 2: tomorrow's credit is today's, and no money is taken while a credit is there.
    const day2 = await useCredit(stall, card.uid, { boothId: B.movie, qty: 1, idempotencyKey: key() }, DAY2);
    expect(day2.bought).toBeNull();
    expect(day2.credits.map((c) => c.itemKey)).toEqual(["go-karting"]);
    expect(await cash(card.id)).toBe(50);
  });

  it("load-credits: a retry loads once; never more than were bought; only the card guest's add-ons", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.entry[0], 2], [T.movie[0], 2]));
    const { card } = await issue({ bookingId: b.id });
    const [, movie] = await ensureEntitlements(b.id);
    const one = OpsLoadCreditsSchema.parse({ credits: [{ entitlementId: movie.id, qty: 1 }], boothId: B.desk, idempotencyKey: key() });
    const a = await loadCredits(desk, card.uid, one, DAY1);
    expect(await loadCredits(desk, card.uid, one, DAY1)).toEqual(a);
    expect((await repo.festival.entitlements.byId(movie.id))!.used).toBe(1);
    expect(await repo.festival.redemptions.byRequest(L, one.idempotencyKey)).toMatchObject([{ kind: "load_card", qty: 1, cardId: card.id, boothId: B.desk, entitlementId: movie.id }]);
    expect(await repo.festival.ledger.byRequest(L, one.idempotencyKey)).toMatchObject([{ type: "credit_load", purse: itemPurse("movie-night", S1), amount: 1, balanceAfter: 1, bookingId: b.id }]);
    expect(await refusal(loadCredits(desk, card.uid, { credits: [{ entitlementId: movie.id, qty: 2 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "not_enough_left", remaining: 1 });
    // Entry is for the gate, not for a card.
    const [entry] = await ensureEntitlements(b.id);
    expect(await refusal(loadCredits(desk, card.uid, { credits: [{ entitlementId: entry.id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 400, code: "not_an_addon" });
    // Someone else's add-on can't be put on this card.
    const other = await book((await makeUser()).id, pick([T.entry[0], 1], [T.dj[0], 1]));
    const [, dj] = await ensureEntitlements(other.id);
    expect(await refusal(loadCredits(desk, card.uid, { credits: [{ entitlementId: dj.id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 403, code: "not_card_guest" });
    expect((await repo.festival.entitlements.byId(dj.id))!.used).toBe(0);
    // An unpaid booking's add-ons stay off cards.
    await repo.bookings.update(other.id, { amountDue: 250 });
    const theirs = await issue({ bookingId: other.id });
    expect(await refusal(loadCredits(desk, theirs.card.uid, { credits: [{ entitlementId: dj.id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "payment_due", amountDue: 250 });
    // A walk-in card issued to the same person's number takes their add-on, and shows their booking from then on.
    await repo.bookings.update(other.id, { amountDue: 0 });
    const loose = await issue({ phone: (await repo.users.byId(other.userId))!.phone });
    expect(loose).toMatchObject({ card: { userId: other.userId, bookingId: null }, linked: true });
    // Someone else's walk-in card can't.
    expect(await refusal(loadCredits(desk, (await issue()).card.uid, { credits: [{ entitlementId: dj.id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 403, code: "not_card_guest" });
    const loaded = await loadCredits(desk, loose.card.uid, { credits: [{ entitlementId: dj.id, qty: 1 }], idempotencyKey: key() }, DAY1);
    expect(loaded.card.userId).toBe(other.userId);
    expect(loaded.booking!.bookingIds).toContain(other.id);
    expect(await refusal(loadCredits(stall, card.uid, one, DAY1))).toMatchObject({ status: 403 });
  });

  it("block stops everything but lookups, until unblocked", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.entry[0], 1], [T.movie[0], 1]));
    const { card } = await issue({ bookingId: b.id, topup: 200 });
    const [, movie] = await ensureEntitlements(b.id);
    await loadCredits(desk, card.uid, { credits: [{ entitlementId: movie.id, qty: 1 }], idempotencyKey: key() }, DAY1);
    expect(await refusal(blockCard(stall, card.uid, OpsBlockCardSchema.parse({ blocked: true }), DAY1))).toMatchObject({ status: 403 });
    expect((await blockCard(desk, card.uid, OpsBlockCardSchema.parse({ blocked: true, note: "reported lost" }), DAY1)).card.status).toBe("blocked");
    await blockCard(desk, card.uid, { blocked: true }, DAY1); // again: nothing new
    expect(await repo.festival.opsEvents.listByListing(L, { kind: "card_blocked", cardId: card.id })).toMatchObject([{ operatorId: desk.user.id, data: { note: "reported lost" } }]);
    const blocked = { status: 409, code: "card_blocked" };
    expect(await refusal(chargeCard(stall, card.uid, await chargeInput([[FOOD.water, 1]], 20), DAY1))).toMatchObject(blocked);
    expect(await refusal(topupCard(desk, card.uid, OpsTopupSchema.parse({ amount: 100, method: "cash", idempotencyKey: key() }), DAY1))).toMatchObject(blocked);
    expect(await refusal(useCredit(stall, card.uid, { boothId: B.movie, qty: 1, idempotencyKey: key() }, DAY1))).toMatchObject(blocked);
    expect(await refusal(loadCredits(desk, card.uid, { credits: [{ entitlementId: movie.id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject(blocked);
    expect(await getCard(stall, card.uid, DAY1)).toMatchObject({ cash: 200, card: { status: "blocked" } });
    expect((await guestLookup(gate, b.id, DAY1)).cards).toMatchObject([{ uid: card.uid, status: "blocked", cash: 200 }]);
    expect((await blockCard(desk, card.uid, { blocked: false }, DAY1)).card.status).toBe("active");
    expect((await chargeCard(stall, card.uid, await chargeInput([[FOOD.water, 1]], 20), DAY1)).card.cash).toBe(180);
  });

  it("replace moves every purse to the new card, once, and retires the old one", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.passTier1, 1], [T.dj[0], 1]));
    const { card: old } = await issue({ bookingId: b.id, topup: 432.5 });
    const addons = (await guestLookup(desk, b.id, DAY1)).addons;
    await loadCredits(desk, old.uid, { credits: addons.map((a) => ({ entitlementId: a.id, qty: 1 })), idempotencyKey: key() }, DAY1);
    await blockCard(desk, old.uid, { blocked: true, note: "lost" }, DAY1); // the usual order: block, then replace
    const before = Object.fromEntries((await repo.festival.balances.listByCard(old.id)).map((x) => [x.purse, x.balance]));
    expect(before).toEqual({ cash: 432.5, [itemPurse("dj", S1)]: 1, "item:go-karting": 1, "item:movie-night": 1 });

    const NEW = uid();
    const taken = await issue();
    expect(await refusal(replaceCard(desk, old.uid, OpsReplaceCardSchema.parse({ newUid: taken.card.uid, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 409, code: "card_exists" });
    expect(await refusal(replaceCard(desk, old.uid, OpsReplaceCardSchema.parse({ newUid: old.uid, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 400 });
    expect(await refusal(replaceCard(stall, old.uid, OpsReplaceCardSchema.parse({ newUid: NEW, idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403 });
    const input = OpsReplaceCardSchema.parse({ newUid: NEW, note: "lost at the food court", idempotencyKey: key() });
    const view = await replaceCard(desk, old.uid, input, DAY1);
    expect(view).toMatchObject({ card: { uid: NEW, status: "active", userId: u.id, bookingId: b.id, holderName: "Riya" }, cash: 432.5, booking: { id: b.id } });
    expect(await replaceCard(desk, old.uid, input, DAY1)).toEqual(view);
    expect(Object.fromEntries((await repo.festival.balances.listByCard(view.card.id)).map((x) => [x.purse, x.balance]))).toEqual(before);
    expect((await repo.festival.balances.listByCard(old.id)).every((x) => x.balance === 0)).toBe(true);
    expect(await repo.festival.cards.byId(old.id)).toMatchObject({ status: "replaced", replacedById: view.card.id });
    const rows = await repo.festival.ledger.byRequest(L, input.idempotencyKey);
    expect(rows.filter((r) => r.type === "transfer_out").map((r) => [r.cardId, r.purse, r.amount, r.balanceAfter]).sort()).toEqual(Object.entries(before).map(([purse, bal]) => [old.id, purse, -bal, 0]).sort());
    expect(rows.filter((r) => r.type === "transfer_in").map((r) => [r.cardId, r.purse, r.amount, r.balanceAfter]).sort()).toEqual(Object.entries(before).map(([purse, bal]) => [view.card.id, purse, bal, bal]).sort());
    expect(rows.every((r) => r.collected === 0 && r.note === "lost at the food court")).toBe(true);

    // The old card refuses everything and points at the new one; the new one works.
    const replaced = { status: 409, code: "card_replaced", replacementUid: NEW };
    expect(await refusal(chargeCard(stall, old.uid, await chargeInput([[FOOD.water, 1]], 20), DAY1))).toMatchObject(replaced);
    expect(await refusal(topupCard(desk, old.uid, OpsTopupSchema.parse({ amount: 100, method: "cash", idempotencyKey: key() }), DAY1))).toMatchObject(replaced);
    expect(await refusal(blockCard(desk, old.uid, { blocked: false }, DAY1))).toMatchObject(replaced);
    expect(await refusal(replaceCard(desk, old.uid, OpsReplaceCardSchema.parse({ newUid: uid(), idempotencyKey: key() }), DAY1))).toMatchObject(replaced);
    expect((await getCard(desk, old.uid, DAY1)).card.status).toBe("replaced");
    expect((await chargeCard(stall, NEW, await chargeInput([[FOOD.water, 1]], 20), DAY1)).card.cash).toBe(412.5);
    expect((await useCredit(stall, NEW, { boothId: B.kart, qty: 1, idempotencyKey: key() }, DAY1)).credits.map((c) => c.itemKey)).toEqual(["dj", "movie-night"]);
  });

  it("order numbers: one series per stall for the whole festival, kept on refunds, none for refused charges", async () => {
    const { card } = await issue({ topup: 500 });
    const water = async (when: Date, extra: Record<string, unknown> = {}) => (await chargeCard(stall, card.uid, await chargeInput([[FOOD.water, 1]], 20, extra), when)).entry;
    const first = await water(DAY1);
    expect(first.orderNo).toEqual(expect.any(Number));
    // A retry is the same order, not a new number.
    const input = await chargeInput([[FOOD.water, 1]], 20);
    const second = (await chargeCard(stall, card.uid, input, DAY1)).entry;
    expect(second.orderNo).toBe(first.orderNo! + 1);
    expect((await chargeCard(stall, card.uid, input, DAY1)).entry.orderNo).toBe(second.orderNo);
    // A refused charge takes no number.
    expect(await refusal(chargeCard(stall, card.uid, await chargeInput([[FOOD.water, 1]], 999), DAY1))).toMatchObject({ status: 409 });
    // The next day carries on from there: numbers don't reset.
    expect((await water(DAY2)).orderNo).toBe(first.orderNo! + 2);
    // Another stall has its own series.
    const chai = (await chargeCard(stall, card.uid, OpsChargeSchema.parse({ boothId: B.chai, items: [{ itemId: CHAI.chai, qty: 1 }], expectedTotal: 20, version: await version(), idempotencyKey: key() }), DAY1)).entry;
    expect(chai.orderNo).toEqual(expect.any(Number));
    expect((await chargeCard(stall, card.uid, OpsChargeSchema.parse({ boothId: B.chai, items: [{ itemId: CHAI.chai, qty: 1 }], expectedTotal: 20, version: await version(), idempotencyKey: key() }), DAY1)).entry.orderNo).toBe(chai.orderNo! + 1);
    // The refund carries the order number (for the VOID slip); top-ups have none.
    const refund = (await refundEntry(desk, second.id, OpsRefundSchema.parse({ note: "wrong order", idempotencyKey: key() }), DAY1)).recent[0];
    expect(refund).toMatchObject({ type: "refund", refId: second.id, orderNo: second.orderNo });
    expect((await repo.festival.ledger.listByCard(card.id, 50)).find((l) => l.type === "topup")!.orderNo).toBeNull();
    // The activity log leads with it.
    expect((await recentActivity(stall, { limit: 50 })).find((r) => r.id === first.id)).toMatchObject({ orderNo: first.orderNo, summary: expect.stringMatching(new RegExp(`^#${first.orderNo} · Charge`)) });
  });

  it("refund: back to the same purse, once only, with permission", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.entry[0], 1], [T.movie[0], 1]));
    const { card } = await issue({ bookingId: b.id, topup: 300 });
    const [, movie] = await ensureEntitlements(b.id);
    await loadCredits(desk, card.uid, { credits: [{ entitlementId: movie.id, qty: 1 }], idempotencyKey: key() }, DAY1);
    const charge = (await chargeCard(stall, card.uid, await chargeInput([[FOOD.pav, 2]], 240), DAY1)).entry;
    const used = (await useCredit(stall, card.uid, { boothId: B.movie, qty: 1, idempotencyKey: key() }, DAY1)).recent[0];

    // Not the gate, and not someone who bills at another stall.
    expect(await refusal(refundEntry(gate, charge.id, OpsRefundSchema.parse({ note: "wrong order", idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403 });
    expect(await refusal(refundEntry(await staffCtx(["charge"], [B.chai]), charge.id, OpsRefundSchema.parse({ note: "wrong order", idempotencyKey: key() }), DAY1))).toMatchObject({ status: 403 });
    expect(await cash(card.id)).toBe(60);
    const input = OpsRefundSchema.parse({ note: "wrong order", idempotencyKey: key() });
    const view = await refundEntry(desk, charge.id, input, DAY1);
    expect(view.cash).toBe(300);
    expect(view.recent[0]).toMatchObject({ type: "refund", purse: CASH_PURSE, amount: 240, balanceAfter: 300, refId: charge.id, collected: 0, note: "wrong order", boothId: B.food, operatorId: desk.user.id, items: charge.items });
    expect(await refundEntry(desk, charge.id, input, DAY1)).toEqual(view); // retry
    expect(await refusal(refundEntry(desk, charge.id, OpsRefundSchema.parse({ note: "again", idempotencyKey: key() }), DAY1))).toMatchObject({ status: 409, code: "already_refunded" });
    expect(await refusal(refundEntry(owner, charge.id, OpsRefundSchema.parse({ note: "again", idempotencyKey: key() }), DAY1))).toMatchObject({ code: "already_refunded" });
    expect(await cash(card.id)).toBe(300);

    // A used credit goes back as a credit, not as money.
    const credit = await refundEntry(desk, used.id, OpsRefundSchema.parse({ note: "show cancelled", idempotencyKey: key() }), DAY1);
    expect(credit.cash).toBe(300);
    expect(credit.credits).toMatchObject([{ purse: itemPurse("movie-night", S1), balance: 1 }]);
    // Top-ups, refunds and other events' rows can't be refunded.
    const topup = (await repo.festival.ledger.listByCard(card.id, 50)).find((l) => l.type === "topup")!;
    expect(await refusal(refundEntry(desk, topup.id, OpsRefundSchema.parse({ note: "nope", idempotencyKey: key() }), DAY1))).toMatchObject({ status: 400, code: "not_refundable" });
    expect(await refusal(refundEntry(desk, view.recent[0].id, OpsRefundSchema.parse({ note: "nope", idempotencyKey: key() }), DAY1))).toMatchObject({ code: "not_refundable" });
    expect(await refusal(refundEntry(desk, "wl_nope", OpsRefundSchema.parse({ note: "nope", idempotencyKey: key() }), DAY1))).toMatchObject({ status: 404 });

    // After a replacement the refund lands on the card that holds the balance now.
    const second = (await chargeCard(stall, card.uid, await chargeInput([[FOOD.water, 1]], 20), DAY1)).entry;
    const next = await replaceCard(desk, card.uid, OpsReplaceCardSchema.parse({ newUid: uid(), idempotencyKey: key() }), DAY1);
    expect(await refundEntry(desk, second.id, OpsRefundSchema.parse({ note: "spilled", idempotencyKey: key() }), DAY1)).toMatchObject({ card: { id: next.card.id }, cash: 300 });
  });
});

describe("GST at a food stall", () => {
  const setGst = async (gstRate: number, gstInclusive: boolean) => {
    await repo.festival.booths.update(B.chai, { gstRate, gstInclusive });
    await bumpOpsVersion(L);
  };
  const chaiInput = async (qty: number, expectedTotal: number, extra: Record<string, unknown> = {}) =>
    OpsChargeSchema.parse({ boothId: B.chai, items: [{ itemId: CHAI.chai, qty }], expectedTotal, version: await version(), idempotencyKey: key(), ...extra });
  const chaiStats = async () => (await festivalStats(L, {}, DAY1)).booths.find((b) => b.boothId === B.chai)!;

  it("added on top: the card pays price + GST, the split is saved, and a refund takes it back out of the reports", async () => {
    const price = (await repo.festival.boothItems.byId(CHAI.chai))!.price;
    const { card } = await issue({ topup: 500 });
    const before = await chaiStats();
    await setGst(5, false);
    expect((await opsState(stall, DAY1)).booths.find((b) => b.id === B.chai)).toMatchObject({ gstRate: 5, gstInclusive: false });

    const sub = price * 3;
    const gst = Math.round(sub * 5) / 100;
    // A device still on the old setting sends the bare total: nothing is taken and it is told to re-price.
    expect(await refusal(chargeCard(stall, card.uid, await chaiInput(3, sub), DAY1))).toMatchObject({ code: "stale_catalog" });
    expect(await cash(card.id)).toBe(500);

    const paid = await chargeCard(stall, card.uid, await chaiInput(3, sub + gst), DAY1);
    expect(paid.entry).toMatchObject({ amount: -(sub + gst), tax: { rate: 5, inclusive: false, taxable: sub, gst } });
    expect(paid.card.cash).toBe(500 - sub - gst);
    expect(await chaiStats()).toMatchObject({ revenue: before.revenue + sub + gst, gst: before.gst + gst });

    // The setting changes afterwards; the charge keeps what it was taken with, and so does its refund.
    await setGst(18, true);
    const view = await refundEntry(desk, paid.entry.id, OpsRefundSchema.parse({ note: "spilled", idempotencyKey: key() }), DAY1);
    expect(view.cash).toBe(500);
    expect(view.recent[0]).toMatchObject({ type: "refund", amount: sub + gst, tax: { rate: 5, inclusive: false, gst } });
    expect(await chaiStats()).toMatchObject({ revenue: before.revenue, gst: before.gst });
    await setGst(0, true);
  });

  it("included in the price: the card pays the menu price and the GST inside it is recorded; a short card is topped up to the paisa", async () => {
    const price = (await repo.festival.boothItems.byId(CHAI.chai))!.price;
    await setGst(5, true);
    const { card } = await issue({ topup: 100 });
    const inside = Math.round((price * 100 * 5) / 105) / 100;
    const paid = await chargeCard(stall, card.uid, await chaiInput(1, price), DAY1);
    expect(paid.entry).toMatchObject({ amount: -price, tax: { rate: 5, inclusive: true, taxable: Math.round((price - inside) * 100) / 100, gst: inside } });

    // 2.5% on top of an odd number of items leaves paise in the bill and in the shortfall.
    await setGst(2.5, false);
    const rest = await cash(card.id);
    const qty = Math.ceil((rest + 1) / price) | 1;
    const total = Math.round(price * qty * 102.5) / 100;
    expect(Number.isInteger(total)).toBe(false);
    const short = await refusal(chargeCard(stall, card.uid, await chaiInput(qty, total), DAY1));
    expect(short).toMatchObject({ code: "insufficient_balance", shortBy: Math.round((total - rest) * 100) / 100 });
    await topupCard(desk, card.uid, OpsTopupSchema.parse({ amount: 500, method: "cash", boothId: B.topup, idempotencyKey: key() }), DAY1);
    const left = Math.round((rest + 500 - total) * 100) / 100;
    const topped = await chargeCard(stall, card.uid, await chaiInput(qty, total), DAY1);
    expect(topped.card.cash).toBe(left);
    expect(topped.entry).toMatchObject({ amount: -total, balanceAfter: left, tax: { rate: 2.5, inclusive: false, taxable: price * qty, gst: Math.round((total - price * qty) * 100) / 100 } });
    await setGst(0, true);
  });

  it("no GST: nothing is saved on the charge", async () => {
    const price = (await repo.festival.boothItems.byId(CHAI.chai))!.price;
    const { card } = await issue({ topup: 100 });
    expect((await chargeCard(stall, card.uid, await chaiInput(1, price), DAY1)).entry.tax).toBeNull();
  });
});

describe("counter sales", () => {
  it("a walk-in with a phone: counter prices, their own account, one booking per request", async () => {
    const phone = "9822200011";
    const input = OpsSellSchema.parse({ boothId: B.desk, customer: { name: "Arjun", phone }, lines: pick([T.entry[0], 2], [T.kart[0], 1]), method: "upi", expectedTotal: 500, version: await version(), idempotencyKey: key() });
    const sold = await sellAtCounter(desk, input, DAY1);
    expect(sold).toMatchObject({ total: 500, card: null, booking: { name: "Arjun", phone, amountDue: 0, entryToday: { qty: 2, remaining: 2 } } });
    const account = (await repo.users.byPhone(phone))!;
    expect(account.name).toBe("Arjun");
    const b = (await repo.bookings.byId(sold.bookingId))!;
    expect(b).toMatchObject({ userId: account.id, source: "host", paymentMethod: "upi", status: "confirmed", notes: null });
    expect(b.items.map((i) => [i.label, i.qty, i.unitPrice])).toEqual([["Entry · Day 1", 2, 150], ["Go-Karting ride · Day 1", 1, 200]]);
    expect(await sellAtCounter(desk, input, DAY1)).toEqual(sold);
    expect((await repo.bookings.listByUser(account.id)).filter((x) => x.listingId === L)).toHaveLength(1);
    expect(await repo.payments.listByBooking(b.id)).toHaveLength(1);
    expect(await repo.festival.opsEvents.listByListing(L, { kind: "sale", bookingId: b.id })).toMatchObject([{ boothId: B.desk, operatorId: desk.user.id, data: { total: 500, method: "upi", day: "2026-12-23", code: sold.code } }]);
    // The gate lets them in on that QR straight away.
    expect((await scanCode(gate, { code: sold.code }, DAY1)).verdict).toBe("ok");
    // Next sale to the same number reuses the account.
    const more = await sellAtCounter(desk, OpsSellSchema.parse({ customer: { name: "Arjun", phone }, lines: pick([T.dj[0], 1]), method: "cash", expectedTotal: 150, version: await version(), idempotencyKey: key() }), LATER);
    expect(more.booking.bookingIds).toEqual([sold.bookingId, more.bookingId]);
  });

  it("stale counter prices change nothing and hand back the fresh state", async () => {
    const bookings = async () => (await repo.bookings.listForTargets([L], [])).length;
    const before = await bookings();
    const input = OpsSellSchema.parse({ boothId: B.desk, customer: { name: "Meera", phone: "9822200012" }, lines: pick([T.entry[0], 1]), method: "cash", expectedTotal: 150, version: await version(), idempotencyKey: key() });
    await repo.listings.updateTicketType(T.entry[0], { counterPrice: 180 });
    const v = await bumpOpsVersion(L);
    const r = await refusal(sellAtCounter(desk, input, DAY1));
    expect(r).toMatchObject({ status: 409, code: "stale_catalog" });
    expect((r.state as OpsState).version).toBe(v);
    expect((r.state as OpsState).saleItems.find((i) => i.ticketTypeId === T.entry[0])!.price).toBe(180);
    // Fresh version, old total; then only the version behind.
    expect(await refusal(sellAtCounter(desk, { ...input, version: v, idempotencyKey: key() }, DAY1))).toMatchObject({ code: "stale_catalog" });
    const v2 = await bumpOpsVersion(L);
    expect(await refusal(sellAtCounter(desk, { ...input, version: v, expectedTotal: 180, idempotencyKey: key() }, DAY1))).toMatchObject({ code: "stale_catalog", state: { version: v2 } });
    expect(await bookings()).toBe(before);
    expect(await repo.festival.opsRequests.get(L, input.idempotencyKey)).toBeNull();
    expect((await sellAtCounter(desk, { ...input, version: v2, expectedTotal: 180 }, DAY1)).total).toBe(180);
    await repo.listings.updateTicketType(T.entry[0], { counterPrice: 150 });
    await bumpOpsVersion(L);
  });

  it("the cart rules still apply, and the permissions", async () => {
    const v = await version();
    const sell = (ctx: OpsContext, extra: Record<string, unknown>) => refusal(sellAtCounter(ctx, OpsSellSchema.parse({ method: "cash", version: v, idempotencyKey: key(), ...extra }), DAY1));
    const someone = { customer: { name: "New", phone: "9811100001" } };
    // Every walk-in sale needs the guest's number.
    expect(() => OpsSellSchema.parse({ method: "cash", version: v, idempotencyKey: key(), lines: pick([T.entry[0], 1]), expectedTotal: 150 })).toThrow();
    expect(() => OpsSellSchema.parse({ method: "cash", version: v, idempotencyKey: key(), customer: { name: "No number", phone: "" }, lines: pick([T.entry[0], 1]), expectedTotal: 150 })).toThrow();
    // An add-on alone, for someone with no entry.
    expect(await sell(desk, { ...someone, lines: pick([T.dj[0], 1]), expectedTotal: 150 })).toMatchObject({ status: 400 });
    expect(await sell(desk, { ...someone, lines: pick(["t_nope", 1]), expectedTotal: 0 })).toMatchObject({ status: 400 });
    expect(await sell(desk, { bookingId: "bk_nope", lines: pick([T.entry[0], 1]), expectedTotal: 150 })).toMatchObject({ status: 404 });
    const cancelled = await book((await makeUser()).id, pick([T.entry[0], 1]), { status: "cancelled" });
    expect(await sell(desk, { bookingId: cancelled.id, lines: pick([T.dj[0], 1]), expectedTotal: 150 })).toMatchObject({ status: 409, code: "booking_invalid" });
    expect(await sell(stall, { ...someone, lines: pick([T.entry[0], 1]), expectedTotal: 150 })).toMatchObject({ status: 403 });
    expect(await sell(desk, { ...someone, boothId: B.food, lines: pick([T.entry[0], 1]), expectedTotal: 150 })).toMatchObject({ status: 403 });
  });

  it("a complimentary sale collects nothing and stays out of the cash columns", async () => {
    const sold = await sellAtCounter(owner, OpsSellSchema.parse({ boothId: B.desk, customer: { name: "Sponsor", phone: "9822200013" }, lines: pick([T.entry[0], 2]), method: "complimentary", expectedTotal: 0, version: await version(), note: "sponsor passes", idempotencyKey: key() }), DAY1);
    expect(sold.total).toBe(0);
    const b = (await repo.bookings.byId(sold.bookingId))!;
    expect(b).toMatchObject({ paymentMethod: "complimentary", price: { subtotal: 0, total: 0 }, notes: "sponsor passes" });
    expect(await repo.payments.listByBooking(b.id)).toEqual([]);
    expect((await handover(owner, undefined, DAY1)).find((r) => r.operatorId === owner.user.id && r.boothId === B.desk)).toMatchObject({ cash: 0, upi: 0, card: 0, counterSales: 0, complimentary: 300, count: 1 });
    // The device may also send the list price as the total: nothing is collected either way.
    const listed = await sellAtCounter(owner, OpsSellSchema.parse({ customer: { name: "Sponsor", phone: "9822200013" }, lines: pick([T.entry[0], 1]), method: "complimentary", expectedTotal: 150, version: await version(), idempotencyKey: key() }), DAY1);
    expect(listed.total).toBe(0);
    expect(await repo.payments.listByBooking(listed.bookingId)).toEqual([]);
  });

  it("with a card: the add-ons just bought go straight onto it, in the same request", async () => {
    const u = await makeUser();
    const pre = await book(u.id, pick([T.entry[0], 1]));
    const { card } = await issue({ bookingId: pre.id });
    const input = OpsSellSchema.parse({ boothId: B.desk, bookingId: pre.id, lines: pick([T.dj[0], 2], [T.kart[0], 1]), method: "card", cardUid: card.uid, expectedTotal: 500, version: await version(), idempotencyKey: key() });
    const sold = await sellAtCounter(desk, input, DAY1);
    expect(sold.card!.credits.map((c) => [c.itemKey, c.sessionId, c.balance])).toEqual([["dj", S1, 2], ["go-karting", S1, 1]]);
    expect(sold.booking.addons.map((a) => [a.itemKey, a.remaining])).toEqual([["dj", 0], ["go-karting", 0]]);
    expect(await sellAtCounter(desk, input, DAY1)).toEqual(sold);
    expect(await repo.festival.balances.get(card.id, itemPurse("dj", S1))).toBe(2);
    const rows = await repo.festival.ledger.byRequest(L, input.idempotencyKey);
    expect(rows.map((r) => [r.type, r.amount, r.collected, r.bookingId])).toEqual([["credit_load", 2, 0, sold.bookingId], ["credit_load", 1, 0, sold.bookingId]]);
    expect((await useCredit(stall, card.uid, { boothId: B.kart, qty: 1, idempotencyKey: key() }, DAY1)).credits.map((c) => c.itemKey)).toEqual(["dj"]);
    // A card that isn't issued is ignored; a blocked one stops the sale.
    expect((await sellAtCounter(desk, OpsSellSchema.parse({ bookingId: pre.id, lines: pick([T.movie[0], 1]), method: "cash", cardUid: "NOTISSUED1", expectedTotal: 250, version: await version(), idempotencyKey: key() }), DAY1)).card).toBeNull();
    await blockCard(desk, card.uid, { blocked: true }, DAY1);
    const count = (await repo.bookings.listByUser(u.id)).length;
    expect(await refusal(sellAtCounter(desk, OpsSellSchema.parse({ bookingId: pre.id, lines: pick([T.movie[0], 1]), method: "cash", cardUid: card.uid, expectedTotal: 250, version: await version(), idempotencyKey: key() }), DAY1))).toMatchObject({ status: 409, code: "card_blocked" });
    expect((await repo.bookings.listByUser(u.id)).length).toBe(count);
  });

  it("phone-less walk-ins share an account but never each other's bookings, cards or add-ons", async () => {
    // Sales made before every walk-in needed a number: the schema refuses them now, but such bookings exist and must keep working.
    const walk = async (name: string, lines: { ticketTypeId: string; qty: number }[], expectedTotal: number, extra: Record<string, unknown> = {}) =>
      sellAtCounter(desk, legacySale({ boothId: B.desk, customer: { name, phone: "" }, lines, method: "cash", expectedTotal, version: await version(), idempotencyKey: key(), ...extra }), DAY1);
    const a = await walk("Stranger A", pick([T.entry[0], 1], [T.movie[0], 1]), 400);
    const b = await walk("Stranger B", pick([T.entry[0], 3], [T.dj[0], 1]), 600);
    const shared = (await repo.users.byPhone(`walkin-${D.hostId}`))!;
    expect((await repo.bookings.byId(a.bookingId))!.userId).toBe(shared.id);
    expect((await repo.bookings.byId(b.bookingId))!.userId).toBe(shared.id);
    expect(a.booking).toMatchObject({ name: "Stranger A", phone: "", bookingIds: [a.bookingId] });
    expect(b.booking.entries.map((e) => e.qty)).toEqual([3]);

    // No number, no card: a phone-less walk-in gives one at the desk. The card is then theirs, and still shows only A's booking.
    expect(await refusal(issueCard(desk, OpsIssueCardSchema.parse({ uid: uid(), boothId: B.desk, bookingId: a.bookingId, expectedTotal: 0, version: await version(), idempotencyKey: key() }), DAY1))).toMatchObject({ status: 400, code: "phone_required" });
    const cardA = await issue({ bookingId: a.bookingId, topup: 100, phone: "9700000002" });
    expect(cardA.card).toMatchObject({ userId: (await repo.users.byPhone("9700000002"))!.id, bookingId: a.bookingId, holderName: "Stranger A", holderPhone: "9700000002" });
    expect(cardA.linked).toBe(true);
    expect(cardA.booking).toMatchObject({ id: a.bookingId, bookingIds: [a.bookingId] });
    expect(cardA.booking!.addons.map((x) => x.itemKey)).toEqual(["movie-night"]);
    const viewA = await getCard(stall, cardA.card.uid, DAY1);
    expect(viewA.booking!.bookingIds).toEqual([a.bookingId]);
    expect(viewA.booking!.entries.map((e) => e.qty)).toEqual([1]);
    expect((await guestLookup(gate, b.bookingId, DAY1)).cards).toEqual([]);
    // B's add-on can't be loaded onto A's card; A's can.
    const djB = b.booking.addons[0];
    expect(await refusal(loadCredits(desk, cardA.card.uid, { credits: [{ entitlementId: djB.id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 403, code: "not_card_guest" });
    expect((await loadCredits(desk, cardA.card.uid, { credits: [{ entitlementId: a.booking.addons[0].id, qty: 1 }], idempotencyKey: key() }, DAY1)).credits.map((c) => c.itemKey)).toEqual(["movie-night"]);
    // Each QR admits only its own people.
    expect((await scanCode(gate, { code: a.code }, DAY1)).booking!.entryToday).toMatchObject({ qty: 1, remaining: 1 });

    // A, already inside, buys DJ at the desk: allowed on the strength of A's own entry, onto A's card.
    const more = await walk("", pick([T.dj[0], 1]), 150, { bookingId: a.bookingId, cardUid: cardA.card.uid, customer: undefined });
    expect(more.booking).toMatchObject({ name: "Stranger A", bookingIds: [more.bookingId] });
    expect(more.card!.credits.map((c) => c.itemKey).sort()).toEqual(["dj", "movie-night"]);
    expect(more.card!.booking!.bookingIds).toEqual([a.bookingId]);
    // A walk-in with no booking given and no entry in the order still can't buy an add-on alone.
    expect(await refusal(walk("Stranger C", pick([T.dj[0], 1]), 150))).toMatchObject({ status: 400 });
  });
});

describe("discounts at a food stall", () => {
  const HOST = () => stall.host.id;
  const at = "2026-12-01T00:00:00.000Z";
  const rule = (patch: Partial<DiscountRule>): DiscountRule => ({ id: newId("dr"), hostId: HOST(), listingId: L, name: "Rule", active: true, target: "stall", boothIds: null, kind: "pct", value: 10, maxDiscount: null, audience: "everyone", tag: null, createdAt: at, ...patch });
  const add = async (patch: Partial<DiscountRule>) => {
    const r = await repo.discounts.rules.insert(rule(patch), null);
    await bumpOpsVersion(L);
    return r;
  };
  const clear = async () => {
    for (const r of await repo.discounts.rules.listByHost(HOST())) await repo.discounts.rules.remove(r.id);
    await bumpOpsVersion(L);
  };
  const tag = (phone: string, t = "prime member", hostId: string | null = HOST()) => repo.discounts.tags.add({ hostId, phone, tag: t, name: null, createdAt: at }, null);
  const foodStats = async () => (await festivalStats(L, {}, DAY1)).booths.find((b) => b.boothId === B.food)!;
  /** A card issued to a named guest with a phone number. */
  const cardFor = async (phone: string, topup = 1000) => {
    const input = OpsIssueCardSchema.parse({ uid: uid(), boothId: B.desk, holderName: "Guest", holderPhone: phone, topup: { amount: topup, method: "cash" }, expectedTotal: topup, version: await version(), idempotencyKey: key() });
    return (await issueCard(desk, input, DAY1)).card;
  };

  it("a rule for everyone: the screen's total already has it, an old screen is told to re-price, and a refund nets the report", async () => {
    const card = await cardFor("9811100001");
    const before = await foodStats();
    const happy = await add({ name: "Happy hour", value: 10, maxDiscount: 20 });
    expect((await opsState(stall, DAY1)).discounts.map((r) => r.name)).toEqual(["Happy hour"]);

    // 2 Pav Bhaji = 240, 10% capped at 20 = 220. A screen that still shows 240 takes nothing.
    expect(await refusal(chargeCard(stall, card.uid, await chargeInput([[FOOD.pav, 2]], 240), DAY1))).toMatchObject({ code: "stale_catalog" });
    expect(await cash(card.id)).toBe(1000);
    const paid = await chargeCard(stall, card.uid, await chargeInput([[FOOD.pav, 2]], 220), DAY1);
    expect(paid.entry).toMatchObject({ amount: -220, discount: { ruleId: happy.id, name: "Happy hour", kind: "pct", value: 10, audience: "everyone", amount: 20 } });
    expect(paid.card.cash).toBe(780);
    expect(await foodStats()).toMatchObject({ revenue: before.revenue + 220, discounts: before.discounts + 20 });

    // The rule goes away; the charge and its refund keep what was taken off at the time.
    await clear();
    const view = await refundEntry(desk, paid.entry.id, OpsRefundSchema.parse({ note: "wrong order", idempotencyKey: key() }), DAY1);
    expect(view.cash).toBe(1000);
    expect(view.recent[0]).toMatchObject({ type: "refund", amount: 220, discount: { name: "Happy hour", amount: 20 } });
    expect(await foodStats()).toMatchObject({ revenue: before.revenue, discounts: before.discounts });
  });

  it("a member tag: the screen shows the normal price and the member's card is charged less at the tap", async () => {
    await add({ name: "Prime", audience: "tag", tag: "prime member", value: 25 });
    await tag("9811100002");
    const member = await cardFor("9811100002");
    const other = await cardFor("9811100003");
    const anonymous = (await issue({ topup: 1000 })).card;
    expect((await getCard(stall, member.uid, DAY1)).memberTags).toEqual(["Prime Member"]);
    expect((await getCard(stall, other.uid, DAY1)).memberTags).toEqual([]);

    // The tap with the screen's total takes nothing: it answers with the discount and the new total to confirm.
    expect(await refusal(chargeCard(stall, member.uid, await chargeInput([[FOOD.momos, 2]], 200), DAY1))).toMatchObject({
      status: 409, code: "discount_applies", listed: 200, was: 200, total: 150, balance: 1000, memberTags: ["Prime Member"], discount: { name: "Prime", amount: 50 },
    });
    expect(await cash(member.id)).toBe(1000);
    // One confirmation: the same order with the new total.
    const paid = await chargeCard(stall, member.uid, await chargeInput([[FOOD.momos, 2]], 150), DAY1);
    expect(paid.entry).toMatchObject({ amount: -150, discount: { name: "Prime", audience: "tag", tag: "prime member", amount: 50 } });
    expect(paid.card.cash).toBe(850);
    // The member's total sent for someone else's card is refused as out of date.
    expect(await refusal(chargeCard(stall, other.uid, await chargeInput([[FOOD.momos, 2]], 150), DAY1))).toMatchObject({ code: "stale_catalog" });
    // Not a member, or a card with no phone number: the price on the screen.
    expect((await chargeCard(stall, other.uid, await chargeInput([[FOOD.momos, 2]], 200), DAY1)).entry).toMatchObject({ amount: -200, discount: null });
    expect((await chargeCard(stall, anonymous.uid, await chargeInput([[FOOD.momos, 2]], 200), DAY1)).entry).toMatchObject({ amount: -200, discount: null });

    // The same tag given by another organiser, or by the platform, opens nothing here.
    await tag("9811100003", "prime member", "h_someone_else");
    await tag("9811100003", "prime member", null);
    expect((await chargeCard(stall, other.uid, await chargeInput([[FOOD.momos, 1]], 100), DAY1)).entry.discount).toBeNull();
    await clear();
  });

  it("desk staff give and remove a tag on a card; it shows on every scan and follows the person, not the plastic", async () => {
    await add({ name: "VIP half price", audience: "tag", tag: "vip", value: 50, boothIds: [B.food] });
    expect((await opsState(desk, DAY1)).memberTags).toContain("vip");
    const tagIt = (c: OpsContext, cardUid: string, body: Record<string, unknown>) => setCardTag(c, cardUid, OpsCardTagSchema.parse(body), DAY1);
    const named = await cardFor("9811100010");
    // A card from before every card needed a holder: no account, no number.
    const anonymous = await repo.festival.cards.insert({ id: newId("wc"), listingId: L, uid: uid(), userId: null, bookingId: null, holderName: null, holderPhone: null, status: "active", issuedBy: desk.user.id, issuedBoothId: B.desk, issuedAt: DAY1.toISOString(), replacedById: null });

    // Any counter that handles cards can tag, but not the gate, and only with tags the organiser set up.
    expect(await refusal(tagIt(gate, named.uid, { tag: "VIP", on: true }))).toMatchObject({ status: 403 });
    expect((await tagIt(stall, named.uid, { tag: "VIP", on: true })).memberTags).toEqual(["VIP"]);
    expect((await tagIt(stall, named.uid, { tag: "VIP", on: false })).memberTags).toEqual([]);
    expect(await refusal(tagIt(desk, named.uid, { tag: "Friends of staff", on: true }))).toMatchObject({ status: 400 });
    expect((await tagIt(desk, named.uid, { tag: "VIP", on: true })).memberTags).toEqual(["VIP"]);
    // Seen wherever the card is read, and at the selected stall the tap answers with the discount.
    expect((await getCard(stall, named.uid, DAY1)).memberTags).toEqual(["VIP"]);
    expect(await refusal(chargeCard(stall, named.uid, await chargeInput([[FOOD.pav, 1]], 120), DAY1))).toMatchObject({ code: "discount_applies", total: 60, memberTags: ["VIP"] });
    // Not at a stall the rule doesn't name.
    const chai = (await repo.festival.boothItems.byId(CHAI.chai))!.price;
    const atChai = OpsChargeSchema.parse({ boothId: B.chai, items: [{ itemId: CHAI.chai, qty: 1 }], expectedTotal: chai, version: await version(), idempotencyKey: key() });
    expect((await chargeCard(stall, named.uid, atChai, DAY1)).entry).toMatchObject({ amount: -chai, discount: null });

    // An old card with nobody behind it is linked to a person first; then it can be tagged. It can't be moved to someone else.
    expect((await getCard(desk, anonymous.uid, DAY1)).linked).toBe(false);
    expect(await refusal(tagIt(desk, anonymous.uid, { tag: "vip", on: true }))).toMatchObject({ status: 400, code: "phone_required" });
    const linked = await linkCardHolder(desk, anonymous.uid, OpsCardHolderSchema.parse({ phone: "9811100011", name: "Old Card" }), DAY1);
    expect(linked).toMatchObject({ linked: true, card: { holderPhone: "9811100011", holderName: "Old Card", userId: (await repo.users.byPhone("9811100011"))!.id } });
    expect((await tagIt(desk, anonymous.uid, { tag: "vip", on: true })).memberTags).toEqual(["VIP"]);
    expect(await refusal(linkCardHolder(desk, anonymous.uid, OpsCardHolderSchema.parse({ phone: "9811100012" }), DAY1))).toMatchObject({ status: 409, code: "card_has_holder" });
    expect(await refusal(linkCardHolder(gate, named.uid, OpsCardHolderSchema.parse({ phone: "9811100012" }), DAY1))).toMatchObject({ status: 403 });

    // The tag is on the person: a replacement card has it too. Removing it ends the discount.
    const fresh = uid();
    await replaceCard(desk, named.uid, OpsReplaceCardSchema.parse({ newUid: fresh, idempotencyKey: key() }), DAY1);
    expect((await getCard(desk, fresh, DAY1)).memberTags).toEqual(["VIP"]);
    expect((await tagIt(desk, fresh, { tag: "vip", on: false })).memberTags).toEqual([]);
    expect((await chargeCard(stall, fresh, await chargeInput([[FOOD.pav, 1]], 120), DAY1)).entry).toMatchObject({ amount: -120, discount: null });
    expect((await repo.festival.opsEvents.listByListing(L)).filter((e) => e.kind === "member_tag").map((e) => e.data?.summary)).toContain(`Member tag given: VIP · card ${named.uid}`);
    await clear();
  });

  it("only the largest discount is given, only at the stalls the rule names, and before GST", async () => {
    await add({ name: "Everyone 10", value: 10 });
    await add({ name: "Prime flat", audience: "tag", tag: "prime member", kind: "flat", value: 30 });
    await add({ name: "Chai only", boothIds: [B.chai], value: 50 });
    await tag("9811100004");
    const card = await cardFor("9811100004");
    // 100: everyone 10 vs member flat 30 → 30. 400: everyone 40 vs member 30 → 40 (never 70).
    expect(await refusal(chargeCard(stall, card.uid, await chargeInput([[FOOD.momos, 1]], 90), DAY1))).toMatchObject({ code: "discount_applies", was: 90, total: 70 });
    expect((await chargeCard(stall, card.uid, await chargeInput([[FOOD.momos, 1]], 70), DAY1)).entry).toMatchObject({ amount: -70, discount: { name: "Prime flat", amount: 30 } });
    expect((await chargeCard(stall, card.uid, await chargeInput([[FOOD.momos, 4]], 360), DAY1)).entry).toMatchObject({ amount: -360, discount: { name: "Everyone 10", amount: 40 } });

    // GST added on top is worked out on what is left after the discount.
    await repo.festival.booths.update(B.food, { gstRate: 5, gstInclusive: false });
    await bumpOpsVersion(L);
    const paid = await chargeCard(stall, card.uid, await chargeInput([[FOOD.momos, 4]], 378), DAY1);
    expect(paid.entry).toMatchObject({ amount: -378, tax: { rate: 5, taxable: 360, gst: 18 }, discount: { amount: 40 } });
    await repo.festival.booths.update(B.food, { gstRate: 0, gstInclusive: true });
    await clear();
  });

  it("a discount that covers the whole bill records the sale and moves no money; a short card is told the discounted bill", async () => {
    await add({ name: "Crew eats free", audience: "tag", tag: "crew", value: 100 });
    await tag("9811100005", "crew");
    const crew = await cardFor("9811100005", 50);
    expect(await refusal(chargeCard(stall, crew.uid, await chargeInput([[FOOD.roll, 2]], 300), DAY1))).toMatchObject({ code: "discount_applies", total: 0 });
    const free = await chargeCard(stall, crew.uid, await chargeInput([[FOOD.roll, 2]], 0), DAY1);
    expect(free.entry).toMatchObject({ type: "charge", amount: 0, balanceAfter: 50, discount: { amount: 300 } });
    expect(free.card.cash).toBe(50);
    await clear();

    await add({ name: "Prime", audience: "tag", tag: "prime member", kind: "flat", value: 100 });
    await tag("9811100006");
    const low = await cardFor("9811100006", 50);
    // Screen says 300; the member's bill is 200; the card has 50.
    expect(await refusal(chargeCard(stall, low.uid, await chargeInput([[FOOD.roll, 2]], 300), DAY1))).toMatchObject({ code: "discount_applies", total: 200, balance: 50 });
    expect(await refusal(chargeCard(stall, low.uid, await chargeInput([[FOOD.roll, 2]], 200), DAY1))).toMatchObject({ code: "insufficient_balance", balance: 50, shortBy: 150, total: 200 });
    await topupCard(desk, low.uid, OpsTopupSchema.parse({ amount: 150, method: "upi", boothId: B.topup, idempotencyKey: key() }), DAY1);
    const paid = await chargeCard(stall, low.uid, await chargeInput([[FOOD.roll, 2]], 200), DAY1);
    expect(paid).toMatchObject({ entry: { amount: -200 }, card: { cash: 0 } });
    await clear();
  });
});

describe("discounts on tickets sold at the counter", () => {
  const at = "2026-12-01T00:00:00.000Z";
  const rule = (patch: Partial<DiscountRule>) =>
    repo.discounts.rules.insert({ id: newId("dr"), hostId: desk.host.id, listingId: L, name: "Rule", active: true, target: "tickets", boothIds: null, kind: "pct", value: 10, maxDiscount: null, audience: "everyone", tag: null, createdAt: at, ...patch }, null);
  const sell = async (customer: { name: string; phone: string }, expectedTotal: number, method = "cash") =>
    sellAtCounter(desk, OpsSellSchema.parse({ boothId: B.desk, customer, lines: pick([T.entry[0], 2]), method, expectedTotal, version: await version(), idempotencyKey: key(), ...(method === "complimentary" ? { note: "guest of the organiser" } : {}) }), DAY1);

  it("a rule for everyone is in the counter total; a member's discount is confirmed once; the platform's rules stay online", async () => {
    const full = (await opsState(desk, DAY1)).saleItems.find((i) => i.ticketTypeId === T.entry[0])!.price * 2;
    await rule({ name: "Counter 10", value: 10 });
    await rule({ name: "VIP half", audience: "tag", tag: "vip", value: 50 });
    await rule({ hostId: null, listingId: null, name: "Platform welcome", kind: "flat", value: full }); // would make it free
    await repo.discounts.tags.add({ hostId: desk.host.id, phone: "9822200001", tag: "vip", name: null, createdAt: at }, null);
    expect((await opsState(desk, DAY1)).ticketDiscounts.map((r) => r.name).sort()).toEqual(["Counter 10", "VIP half"]);

    // Anyone: 10% off, and the old full total is refused as out of date.
    expect(await refusal(sell({ name: "Walk In", phone: "9822200002" }, full))).toMatchObject({ code: "stale_catalog" });
    const plain = await sell({ name: "Walk In", phone: "9822200002" }, full * 0.9);
    expect(plain.total).toBe(full * 0.9);
    expect((await repo.bookings.byId(plain.bookingId))!.price).toMatchObject({ subtotal: full, discount: full * 0.1, total: full * 0.9, discountRule: { name: "Counter 10", fundedBy: "host" } });

    // A member: nothing is sold at the screen's total; the answer carries the discount and the new total to confirm.
    expect(await refusal(sell({ name: "Vee", phone: "9822200001" }, full * 0.9))).toMatchObject({ status: 409, code: "discount_applies", was: full * 0.9, total: full / 2, memberTags: ["VIP"], discount: { name: "VIP half" } });
    const vip = await sell({ name: "Vee", phone: "9822200001" }, full / 2);
    expect(vip.total).toBe(full / 2);
    expect((await repo.payments.listByBooking(vip.bookingId)).map((p) => p.amount)).toEqual([full / 2]);
    expect(vip.booking.memberTags).toEqual(["VIP"]);

    // Complimentary stays complimentary, with no discount recorded.
    const comp = await sellAtCounter(owner, OpsSellSchema.parse({ boothId: B.desk, customer: { name: "Guest", phone: "9822200003" }, lines: pick([T.entry[0], 1]), method: "complimentary", note: "guest of the organiser", expectedTotal: 0, version: await version(), idempotencyKey: key() }), DAY1);
    expect((await repo.bookings.byId(comp.bookingId))!.price).toMatchObject({ discount: 0, total: 0 });
    for (const r of [...(await repo.discounts.rules.listByHost(desk.host.id)), ...(await repo.discounts.rules.listByHost(null))]) await repo.discounts.rules.remove(r.id);
  });
});

describe("a stall's bills", () => {
  // The chai stall on day 3: nothing else in this file bills there that day.
  const DAY3 = new Date("2026-12-25T18:00:00+05:30");
  const CHAI_MENU = { chai: "bi_wc_chai_1", bun: "bi_wc_chai_2", samosa: "bi_wc_chai_3" };
  const chaiCharge = async (cardUid: string, items: [string, number][], expectedTotal: number, at: Date, note?: string) =>
    (await chargeCard(stall, cardUid, OpsChargeSchema.parse({ boothId: B.chai, items: items.map(([itemId, qty]) => ({ itemId, qty })), expectedTotal, version: await version(), idempotencyKey: key(), ...(note ? { note } : {}) }), at)).entry;
  const at = (min: number) => new Date(DAY3.getTime() + min * 60_000);
  const list = (ctx: OpsContext, opts: Parameters<typeof boothBills>[1] = {}) => boothBills(ctx, { boothId: B.chai, day: "2026-12-25", ...opts });

  it("lists, searches, filters, pages and totals a stall's bills, and shows refunds", async () => {
    const a = (await issue({ topup: 500 })).card;
    const b = (await issue({ topup: 500 })).card;
    const c1 = await chaiCharge(a.uid, [[CHAI_MENU.chai, 2]], 40, at(0));
    const c2 = await chaiCharge(a.uid, [[CHAI_MENU.bun, 1]], 40, at(1), "table 4");
    const c3 = await chaiCharge(b.uid, [[CHAI_MENU.samosa, 2], [CHAI_MENU.chai, 1]], 70, at(2));
    const c4 = await chaiCharge(b.uid, [[CHAI_MENU.samosa, 1]], 25, at(3));
    await chaiCharge(b.uid, [[CHAI_MENU.chai, 1]], 20, DAY2); // another day

    // Who may look: staff who bill at that stall. Not the gate, and not a booth of another kind of event.
    expect(await refusal(list(gate))).toMatchObject({ status: 403 });
    expect(await refusal(boothBills(stall, {}))).toMatchObject({ status: 400 });
    expect(await refusal(boothBills(stall, { boothId: "bt_nope" }))).toMatchObject({ status: 404 });
    expect(await refusal(list(stall, { day: "25 Dec" }))).toMatchObject({ status: 400 });

    const all = await list(stall);
    expect(all.bills.map((x) => x.id)).toEqual([c4.id, c3.id, c2.id, c1.id]);
    expect(all).toMatchObject({ total: 4, page: 1, stats: { bills: 4, gross: 175, refundedBills: 0, refunded: 0, sales: 175 } });
    expect(all.bills[1]).toMatchObject({ orderNo: c3.orderNo, amount: 70, cardUid: b.uid, operatorName: "Food & activities (demo)", refund: null, day: "2026-12-25", items: [{ name: "Samosa", qty: 2 }, { name: "Masala Chai", qty: 1 }] });
    expect(all.bills[2].note).toBe("table 4");
    // The holder stays out of it.
    expect(JSON.stringify(all)).not.toContain(b.holderPhone!);

    // Every day: the day-2 bill joins in.
    expect((await list(stall, { day: null })).total).toBeGreaterThanOrEqual(5);

    // Search: order number, card number, item, remark. Totals stay those of the day.
    expect((await list(stall, { q: `#${c2.orderNo}` })).bills.map((x) => x.id)).toEqual([c2.id]);
    expect((await list(stall, { q: a.uid.toLowerCase() })).bills.map((x) => x.id)).toEqual([c2.id, c1.id]);
    // A bare number is the order number, not every bill with that digit in a quantity or a price.
    expect((await list(stall, { q: String(c2.orderNo) })).bills.map((x) => x.id)).toEqual([c2.id]);
    expect((await list(stall, { q: "2" })).bills.every((x) => x.orderNo === 2)).toBe(true);
    expect((await list(stall, { q: "40" })).bills.every((x) => x.orderNo === 40)).toBe(true);
    expect((await list(stall, { q: "samosa" })).bills.map((x) => x.id)).toEqual([c4.id, c3.id]);
    const byRemark = await list(stall, { q: "Table 4" });
    expect(byRemark.bills.map((x) => x.id)).toEqual([c2.id]);
    expect(byRemark).toMatchObject({ total: 1, stats: { bills: 4, gross: 175 } });
    expect((await list(stall, { q: "100%" })).total).toBe(0);
    expect((await list(stall, { q: "no such thing" })).bills).toEqual([]);

    // Pages don't overlap and the total is the whole match.
    const p1 = await list(stall, { pageSize: 3 });
    const p2 = await list(stall, { pageSize: 3, page: 2 });
    expect([p1.bills.length, p2.bills.length, p1.total, p2.total, p2.page]).toEqual([3, 1, 4, 4, 2]);
    expect([...p1.bills, ...p2.bills].map((x) => x.id)).toEqual([c4.id, c3.id, c2.id, c1.id]);
    expect((await list(stall, { pageSize: 3, page: 9 })).bills).toEqual([]);

    // A refund shows on the bill and comes off the sales.
    await refundEntry(desk, c3.id, OpsRefundSchema.parse({ note: "cold samosa", idempotencyKey: key() }), at(5));
    const after = await list(stall);
    expect(after.stats).toEqual({ bills: 4, gross: 175, refundedBills: 1, refunded: 70, sales: 105 });
    expect(after.bills.find((x) => x.id === c3.id)!.refund).toMatchObject({ note: "cold samosa", operatorName: "Desk & top-up (demo)" });
    expect((await list(stall, { status: "refunded" })).bills.map((x) => x.id)).toEqual([c3.id]);
    const paid = await list(stall, { status: "paid" });
    expect(paid.bills.map((x) => x.id)).toEqual([c4.id, c2.id, c1.id]);
    expect(paid.total).toBe(3);
    expect((await list(stall, { status: "refunded", q: "chai" })).bills.map((x) => x.id)).toEqual([c3.id]);
    // Whoever bills at the stall can refund its bills, once.
    const own = await refundEntry(stall, c4.id, OpsRefundSchema.parse({ note: "dropped it", idempotencyKey: key() }), at(6));
    expect(own.recent[0]).toMatchObject({ type: "refund", refId: c4.id, amount: 25, operatorId: stall.user.id, boothId: B.chai });
    expect(await refusal(refundEntry(stall, c4.id, OpsRefundSchema.parse({ note: "again", idempotencyKey: key() }), at(7)))).toMatchObject({ code: "already_refunded" });
    expect((await list(stall)).stats).toEqual({ bills: 4, gross: 175, refundedBills: 2, refunded: 95, sales: 80 });
    // The refund row itself is not a bill.
    expect((await list(stall)).bills.length).toBe(4);

    // Counters that add balance see every transaction of the event, and can refund any charge.
    const topupOnly = await staffCtx(["topup"], [B.topup]);
    expect(await refusal(eventTransactions(stall, {}))).toMatchObject({ status: 403 });
    expect(await refusal(eventTransactions(gate, {}))).toMatchObject({ status: 403 });
    expect(await refusal(eventTransactions(topupOnly, { day: "25 Dec" }))).toMatchObject({ status: 400 });
    const day3 = await eventTransactions(topupOnly, { day: "2026-12-25" });
    // Four charges and two refunds that day; nothing was topped up.
    expect(day3.rows.map((r) => r.type)).toEqual(["refund", "refund", "charge", "charge", "charge", "charge"]);
    expect(day3).toMatchObject({ total: 6, page: 1, stats: { count: 6, collected: 0, loaded: 0, spent: 175, refunded: 95 } });
    expect(day3.rows.find((r) => r.id === c3.id)).toMatchObject({ money: true, amount: -70, cardUid: b.uid, boothId: B.chai, boothName: "Chai Stall", refund: { note: "cold samosa" } });
    expect(day3.rows.find((r) => r.id === c1.id)!.refund).toBeNull();
    expect((await eventTransactions(topupOnly, { day: "2026-12-25", kind: "refund" })).rows.map((r) => r.amount)).toEqual([25, 70]);
    expect((await eventTransactions(topupOnly, { day: "2026-12-25", kind: "charge", q: a.uid })).rows.map((r) => r.id)).toEqual([c2.id, c1.id]);
    expect((await eventTransactions(topupOnly, { day: "2026-12-25", kind: "topup" })).total).toBe(0);
    const tp1 = await eventTransactions(topupOnly, { day: "2026-12-25", pageSize: 4 });
    const tp2 = await eventTransactions(topupOnly, { day: "2026-12-25", pageSize: 4, page: 2 });
    expect([tp1.rows.length, tp2.rows.length, tp2.total]).toEqual([4, 2, 6]);
    // Every day: the top-ups that loaded these two cards are there, with the money taken for them.
    const loads = await eventTransactions(topupOnly, { kind: "topup", q: a.uid });
    expect(loads.rows).toMatchObject([{ type: "topup", amount: 500, collected: 500, method: "cash", cardUid: a.uid }]);
    expect(loads.stats.collected).toBeGreaterThanOrEqual(1000);
    await refundEntry(topupOnly, c1.id, OpsRefundSchema.parse({ note: "guest left", idempotencyKey: key() }), at(8));
    expect((await eventTransactions(topupOnly, { day: "2026-12-25" })).stats).toMatchObject({ count: 7, spent: 175, refunded: 135 });
  });
});
