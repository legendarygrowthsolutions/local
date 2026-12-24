import { beforeAll, describe, expect, it, vi } from "vitest";
import { CASH_PURSE, itemPurse, OpsIssueCardSchema, type Booking, type BookingItem, type LedgerEntry, type LedgerLine, type LedgerTax, type LedgerType, type Redemption, type User, type WalletCard, type WalletMethod } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, applyWinterCarnivalSetup, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow } from "@/test/fixtures";
import { resolveHostContext, type HostContext } from "../host";
import { ensureEntitlements } from "./entitlements";
import { handover } from "./handover";
import { resolveOpsContext } from "./ops-context";
import { issueCard, refundEntry, useCredit as takeCredit } from "./wallet";
import {
  festivalAudit, festivalExportCsv, festivalStats, hideMoney, hostFestivalAudit, hostFestivalExport, hostFestivalStats, opsFestivalStats, parseDay, type FestivalStatsResult,
} from "./stats";

/**
 * One scenario, written straight through the repositories (no staff-portal services), then every
 * section of the stats is checked against numbers worked out by hand, plus the identities that tie
 * the sections together.
 *
 *   B1 online   Riya   2 × Entry D1 (200) + DJ D1 (150) + Movie D2 (250) + Entry D2 (100) = 700, ₹100 off → 600
 *   B2 online   Sam    Season Pass tier 1 (500): entry on all 4 days + 1 Movie Night + 1 Go-Karting credit
 *   B3 counter  cash   Entry D1 (150) + 2 × Go-Karting D1 (400) = 550, sold by the desk on Day 1
 *   B4 counter  UPI    Entry D2 (150), sold by the desk on Day 2 (an ops event ties it to the Help Desk)
 *   B5 counter  comp   Entry D1 (150), complimentary: revenue by ticket value, nothing to hand over
 *   B6 cancelled, B7 held: never counted
 *   B8 counter  cash   Entry D2 (150), cancelled afterwards: no longer a sale, still in the handover and the log
 */

const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const L = D.listingId;
const T = D.tickets;
const B = D.booths;
const [S1, S2] = D.sessionIds;
const D1 = "2026-12-23";
const D2 = "2026-12-24";
/** An instant on an event day, IST wall clock. */
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`).toISOString();

const item = (ticketTypeId: string, sessionId: string | null, label: string, qty: number, unitPrice: number): BookingItem => ({ ticketTypeId, sessionId, resourceId: null, startsAt: null, endsAt: null, label, qty, unitPrice });

async function book(user: User, items: BookingItem[], patch: Partial<Booking> = {}) {
  const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const discount = patch.price?.discount ?? 0;
  return repo.bookings.insert(
    bookingRow({ userId: user.id, listingId: L, cityId: D.cityId, title: "Winter Carnival", items, attendee: { name: user.name ?? "Guest", phone: user.phone, answers: {} }, ...patch, price: { subtotal, discount, convenienceFee: 0, gstOnFee: 0, total: subtotal - discount } }),
  );
}

async function issue(uid: string, booking: Booking, by: User, boothId: string, issuedAt: string): Promise<WalletCard> {
  return repo.festival.cards.insert({ id: newId("wc"), listingId: L, uid, userId: booking.userId, bookingId: booking.id, holderName: booking.attendee?.name ?? null, holderPhone: booking.attendee?.phone ?? null, status: "active", issuedBy: by.id, issuedBoothId: boothId, issuedAt, replacedById: null });
}

interface LedOpts { purse?: string; boothId?: string | null; by: User; at: string; day?: string; collected?: number; method?: WalletMethod | null; items?: LedgerLine[] | null; refId?: string | null; note?: string | null; tax?: LedgerTax | null; discount?: LedgerEntry["discount"] }
/** A ledger row AND the balance change it records, as the wallet service does. */
async function led(card: WalletCard, type: LedgerType, amount: number, o: LedOpts): Promise<LedgerEntry> {
  const purse = o.purse ?? CASH_PURSE;
  let balanceAfter = await repo.festival.balances.get(card.id, purse);
  if (amount > 0) balanceAfter = await repo.festival.balances.credit(card.id, purse, amount);
  else if (amount < 0) {
    const left = await repo.festival.balances.debit(card.id, purse, -amount);
    if (left === null) throw new Error(`card ${card.uid} is short on ${purse}`);
    balanceAfter = left;
  }
  return repo.festival.ledger.insert({
    id: newId("wl"), listingId: L, cardId: card.id, purse, type, amount, balanceAfter, collected: o.collected ?? 0, method: o.method ?? null, boothId: o.boothId ?? null, operatorId: o.by.id,
    note: o.note ?? null, items: o.items ?? null, refId: o.refId ?? null, bookingId: card.bookingId, day: o.day ?? new Date(new Date(o.at).getTime() + 330 * 60_000).toISOString().slice(0, 10), requestId: newId("rq"), createdAt: o.at, tax: o.tax ?? null, discount: o.discount ?? null, orderNo: null,
  });
}

async function redeem(entitlementId: string, kind: Redemption["kind"], qty: number, o: { boothId: string | null; by: User; at: string; day: string; cardId?: string }) {
  const e = (await repo.festival.entitlements.byId(entitlementId))!;
  expect(await repo.festival.entitlements.consume(e.id, qty)).toBe(true);
  return repo.festival.redemptions.insert({ id: newId("rd"), entitlementId: e.id, bookingId: e.bookingId, listingId: L, kind, qty, boothId: o.boothId, operatorId: o.by.id, cardId: o.cardId ?? null, day: o.day, requestId: newId("rq"), createdAt: o.at });
}

const sum = <X,>(rows: X[], f: (x: X) => number) => Math.round(rows.reduce((s, x) => s + f(x) * 100, 0)) / 100;

let owner: User;
let desk: User;
let gate: User;
let food: User;
let riya: User;
let b1: Booking;
let b2: Booking;
let b3: Booking;
let b4: Booking;
let c1: WalletCard;
let c2: WalletCard;
let c3: WalletCard;
let chargeA: LedgerEntry;

beforeAll(async () => {
  await seedFestivalDemo(rootDb());
  owner = (await repo.users.byId(D.ownerUserId))!;
  desk = await makeUser({ phone: D.staff.desk.phone, name: "Desk person" });
  gate = await makeUser({ phone: D.staff.gate.phone, name: "Gate person" });
  food = await makeUser({ phone: D.staff.booth.phone, name: "Food person" });
  await repo.festival.staff.update(D.staff.desk.id, { userId: desk.id });
  await repo.festival.staff.update(D.staff.gate.id, { userId: gate.id });
  riya = await makeUser({ name: "Riya", phone: "9811111111" });
  const sam = await makeUser({ name: "Sam", phone: "9822222222" });
  const walkIn = await makeUser({ name: "Walk-in", phone: "9833333333" });

  b1 = await book(riya, [item(T.entry[0], S1, "Entry · Day 1", 2, 100), item(T.dj[0], S1, "DJ on Track · Day 1", 1, 150), item(T.movie[1], S2, "Movie Night · Day 2", 1, 250), item(T.entry[1], S2, "Entry · Day 2", 1, 100)], {
    paymentRef: "pay_1", createdAt: at("2026-12-01", "10:00"), price: { subtotal: 0, discount: 100, convenienceFee: 0, gstOnFee: 0, total: 0 },
  });
  b2 = await book(sam, [item(T.passTier1, null, "Season Pass (first 100)", 1, 500)], { paymentRef: "pay_2", createdAt: at("2026-12-02", "10:00") });
  b3 = await book(walkIn, [item(T.entry[0], S1, "Entry · Day 1", 1, 150), item(T.kart[0], S1, "Go-Karting ride · Day 1", 2, 200)], { source: "host", paymentMethod: "cash", createdBy: desk.id, createdAt: at(D1, "18:00") });
  b4 = await book(walkIn, [item(T.entry[1], S2, "Entry · Day 2", 1, 150)], { source: "host", paymentMethod: "upi", createdBy: desk.id, createdAt: at(D2, "17:00") });
  const b5 = await book(walkIn, [item(T.entry[0], S1, "Entry · Day 1", 1, 150)], { source: "host", paymentMethod: "complimentary", createdBy: desk.id, createdAt: at(D1, "18:30") });
  await book(riya, [item(T.entry[0], S1, "Entry · Day 1", 5, 100)], { status: "cancelled" });
  // B8: sold at the counter for cash on Day 2, cancelled later. Not a sale any more, but the cash was taken.
  const b8 = await book(walkIn, [item(T.entry[1], S2, "Entry · Day 2", 1, 150)], { source: "host", paymentMethod: "cash", createdBy: desk.id, createdAt: at(D2, "17:30"), status: "cancelled" });
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId: L, kind: "sale", boothId: null, operatorId: desk.id, cardId: null, bookingId: b8.id, data: { code: b8.code, total: 150, value: 150, method: "cash", day: D2 }, createdAt: b8.createdAt });
  await book(riya, [item(T.entry[0], S1, "Entry · Day 1", 7, 100)], { status: "held" });
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId: L, kind: "sale", boothId: B.desk, operatorId: desk.id, cardId: null, bookingId: b4.id, data: { code: b4.code, total: 150, value: 150, method: "upi", day: D2 }, createdAt: b4.createdAt });
  // The other two were sold away from any booth (the event is still the staff portal's record of the sale).
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId: L, kind: "sale", boothId: null, operatorId: desk.id, cardId: null, bookingId: b3.id, data: { code: b3.code, total: 550, value: 550, method: "cash", day: D1 }, createdAt: b3.createdAt });
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId: L, kind: "sale", boothId: null, operatorId: desk.id, cardId: null, bookingId: b5.id, data: { code: b5.code, total: 0, value: 150, method: "complimentary", day: D1 }, createdAt: b5.createdAt });

  // Only the bookings that were scanned have entitlement rows; B4 and B5 are counted from the booking alone.
  for (const b of [b1, b2, b3]) await ensureEntitlements(b.id);

  // Gate. 18:45 IST; 00:15 IST after midnight (still Day 1's ticket); a pass holder on Day 2.
  await redeem(`ent_${b1.id}_0`, "admit", 2, { boothId: B.gate, by: gate, at: "2026-12-23T13:15:00.000Z", day: D1 });
  await redeem(`ent_${b3.id}_0`, "admit", 1, { boothId: B.gate, by: gate, at: "2026-12-23T18:45:00.000Z", day: D2 });
  await redeem(`ent_${b2.id}_0_${S2}`, "admit", 1, { boothId: B.gate, by: gate, at: "2026-12-24T11:05:00.000Z", day: D2 });

  // Day 1 wallet.
  c1 = await issue("AA11BB22", b1, desk, B.desk, at(D1, "16:30"));
  await led(c1, "card_fee", 0, { boothId: B.desk, by: desk, at: at(D1, "16:30"), collected: 50, method: "cash" });
  await led(c1, "topup", 500, { boothId: B.topup, by: desk, at: at(D1, "16:35"), collected: 500, method: "cash" });
  await led(c1, "topup", 300, { boothId: B.topup, by: desk, at: at(D1, "16:40"), collected: 300, method: "upi" });
  await led(c1, "comp_topup", 100, { boothId: B.desk, by: desk, at: at(D1, "16:45"), method: "complimentary", note: "Sponsor guest" });
  chargeA = await led(c1, "charge", -240, { boothId: B.food, by: food, at: at(D1, "19:00"), items: [{ itemId: "bi_wc_food1_1", name: "Pav Bhaji", qty: 2, unitPrice: 120 }] });
  const chargeB = await led(c1, "charge", -60, { boothId: B.chai, by: food, at: at(D1, "19:30"), items: [{ itemId: "bi_wc_chai_1", name: "Masala Chai", qty: 3, unitPrice: 20 }] });
  await led(c1, "refund", 60, { boothId: B.chai, by: desk, at: at(D1, "19:35"), items: chargeB.items, refId: chargeB.id, note: "Wrong order" });
  await led(c1, "charge", -35, { boothId: B.chai, by: food, at: at(D1, "20:00") });
  // Add-ons: Riya's Day 2 Movie Night goes onto her card; a walk-in's go-kart ride is used straight from the QR.
  const moviePurse = itemPurse("movie-night", S2);
  await redeem(`ent_${b1.id}_2`, "load_card", 1, { boothId: B.desk, by: desk, at: at(D1, "16:50"), day: D1, cardId: c1.id });
  await led(c1, "credit_load", 1, { purse: moviePurse, boothId: B.desk, by: desk, at: at(D1, "16:50"), items: [{ itemId: null, name: "Movie Night", qty: 1, unitPrice: 0 }] });
  await redeem(`ent_${b3.id}_1`, "use", 1, { boothId: B.kart, by: food, at: at(D1, "20:30"), day: D1 });

  // Day 2: Riya's card is replaced (money and the credit move), Sam gets a card and loads his pass's go-kart credit.
  c3 = await issue("CC33DD44", b1, desk, B.desk, at(D2, "16:10"));
  const out = await led(c1, "transfer_out", -625, { by: desk, at: at(D2, "16:10") });
  await led(c3, "transfer_in", 625, { by: desk, at: at(D2, "16:10"), refId: out.id });
  const outCredit = await led(c1, "transfer_out", -1, { purse: moviePurse, by: desk, at: at(D2, "16:10") });
  await led(c3, "transfer_in", 1, { purse: moviePurse, by: desk, at: at(D2, "16:10"), refId: outCredit.id });
  await repo.festival.cards.update(c1.id, { status: "replaced", replacedById: c3.id });
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId: L, kind: "card_replaced", boothId: null, operatorId: desk.id, cardId: c3.id, bookingId: b1.id, data: { oldUid: c1.uid, newUid: c3.uid }, createdAt: at(D2, "16:10") });
  await led(c3, "refund", 240, { boothId: B.food, by: desk, at: at(D2, "16:20"), items: chargeA.items, refId: chargeA.id, note: "Stale food" });
  const use1 = await led(c3, "credit_use", -1, { purse: moviePurse, boothId: B.movie, by: food, at: at(D2, "20:00") });
  await led(c3, "refund", 1, { purse: moviePurse, boothId: B.movie, by: desk, at: at(D2, "20:02"), refId: use1.id });
  await led(c3, "credit_use", -1, { purse: moviePurse, boothId: B.movie, by: food, at: at(D2, "20:05") });

  c2 = await issue("EE55FF66", b2, desk, B.desk, at(D2, "16:15"));
  await led(c2, "topup", 1000, { boothId: B.topup, by: owner, at: at(D2, "16:16"), collected: 1000, method: "card" });
  await led(c2, "charge", -150, { boothId: B.food, by: food, at: at(D2, "19:00"), items: [{ itemId: "bi_wc_food1_3", name: "Paneer Tikka Roll", qty: 1, unitPrice: 150 }] });
  await led(c2, "adjust", 20, { by: owner, at: at(D2, "21:00"), note: "Reader double-tapped" });
  await redeem(`ent_${b2.id}_0_c_go-karting`, "load_card", 1, { boothId: B.desk, by: desk, at: at(D2, "16:17"), day: D2, cardId: c2.id });
  await led(c2, "credit_load", 1, { purse: itemPurse("go-karting"), boothId: B.desk, by: desk, at: at(D2, "16:17") });

  await repo.festival.opsEvents.insert({
    id: newId("oe"), listingId: L, kind: "setup.prices", boothId: null, operatorId: owner.id, cardId: null, bookingId: null, createdAt: at("2026-12-20", "11:00"),
    data: { changed: [{ ticketTypeId: T.dj[2], label: "DJ on Track · Day 3", before: { price: 200 }, after: { price: 250 } }], added: [], removed: [] },
  });
}, 60_000);

/** The identities that must hold for ANY stats, filtered or not. */
function reconciles(s: FestivalStatsResult) {
  // Sales: the same total cut four ways.
  expect(sum([s.sales], (x) => x.online + x.counter)).toBe(s.sales.revenue);
  expect(sum(s.sales.byItem, (i) => i.revenue)).toBe(s.sales.revenue);
  expect(sum(s.sales.byItem, (i) => i.online)).toBe(s.sales.online);
  expect(sum(s.sales.byItem, (i) => i.counter)).toBe(s.sales.counter);
  expect(sum(s.sales.byMethod, (m) => m.amount)).toBe(s.sales.revenue);
  expect(s.sales.byMethod.reduce((n, m) => n + m.count, 0)).toBe(s.sales.orders);
  // Add-ons: every unit sold is on a card, used, or still unused.
  for (const a of s.addons) expect([a.itemKey, a.loadedToCards + a.used + a.unused]).toEqual([a.itemKey, a.sold]);
  // Wallet: top-ups by method add up; booths' takings are what was spent less what was refunded.
  expect(sum(s.wallet.byMethod, (m) => m.amount)).toBe(sum([s.wallet], (x) => x.loaded + x.complimentary));
  expect(sum(s.booths, (b) => b.revenue)).toBe(sum([s.wallet], (x) => x.spent - x.refunded));
  expect(sum(s.booths, (b) => b.topups)).toBe(s.wallet.loaded);
  // Handover: complimentary is never in the money columns; counter sales are part of them.
  expect(sum(s.operators, (o) => o.cash + o.upi + o.card)).toBe(sum([s], (x) => x.wallet.loaded + x.wallet.cardFees) + sum(s.operators, (o) => o.counterSales));
}

describe("festivalStats: whole event", () => {
  let s: FestivalStatsResult;
  beforeAll(async () => {
    s = await festivalStats(L, {}, NOW);
  });

  it("lists the event's days and reconciles", () => {
    expect(s.day).toBeNull();
    expect(s.generatedAt).toBe(NOW.toISOString());
    expect(s.days).toEqual(D.sessionIds.map((sessionId, i) => ({ day: `2026-12-${23 + i}`, sessionId, label: `Day ${i + 1}` })));
    reconciles(s);
  });

  it("sales count confirmed bookings only, by ticket value, split online / counter", () => {
    expect(s.sales).toMatchObject({ revenue: 1950, orders: 5, online: 1100, counter: 850 });
    // B1's ₹100 discount is spread over its lines in paise; the last line takes the rounding.
    expect(s.sales.byItem).toEqual([
      { itemKey: "entry", name: "Entry", kind: "entry", qty: 6, revenue: 707.15, online: 257.15, counter: 450, imported: 0 },
      { itemKey: "go-karting", name: "Go-Karting ride", kind: "addon", qty: 2, revenue: 400, online: 0, counter: 400, imported: 0 },
      { itemKey: "movie-night", name: "Movie Night", kind: "addon", qty: 1, revenue: 214.28, online: 214.28, counter: 0, imported: 0 },
      { itemKey: "dj", name: "DJ on Track", kind: "addon", qty: 1, revenue: 128.57, online: 128.57, counter: 0, imported: 0 },
      { itemKey: "season-pass", name: "Season Pass", kind: "pass", qty: 1, revenue: 500, online: 500, counter: 0, imported: 0 },
    ]);
    expect(s.sales.byDay).toEqual([
      { day: D1, label: "Day 1", revenue: 999.99, orders: 3 },
      { day: D2, label: "Day 2", revenue: 450.01, orders: 2 },
      { day: "2026-12-25", label: "Day 3", revenue: 0, orders: 0 },
      { day: "2026-12-26", label: "Day 4", revenue: 0, orders: 0 },
    ]);
    // Passes have no day: the days plus the passes are the whole.
    expect(sum(s.sales.byDay, (d) => d.revenue) + 500).toBe(s.sales.revenue);
    expect(s.sales.byMethod).toEqual([
      { method: "online", amount: 1100, count: 2 },
      { method: "cash", amount: 550, count: 1 },
      { method: "complimentary", amount: 150, count: 1 },
      { method: "upi", amount: 150, count: 1 },
    ]);
    expect(s.sales.passTiers).toEqual([
      { id: T.passTier1, name: "Season Pass (first 100)", sold: 1, qty: 100 },
      { id: T.passTier2, name: "Season Pass", sold: 0, qty: 9999 },
    ]);
  });

  it("gate: expected comes from bookings (scanned or not, passes on every day), admitted from redemptions", () => {
    expect(s.gate.byDay).toEqual([
      { day: D1, label: "Day 1", admitted: 3, expected: 5 },
      { day: D2, label: "Day 2", admitted: 1, expected: 3 },
      { day: "2026-12-25", label: "Day 3", admitted: 0, expected: 1 },
      { day: "2026-12-26", label: "Day 4", admitted: 0, expected: 1 },
    ]);
    expect(s.gate).toMatchObject({ admitted: 4, expected: 10 });
    // Hours are IST (13:15Z is 6:45 PM; 18:45Z is 12:15 AM), in evening order with the gaps filled.
    expect(s.gate.byHour).toEqual([
      { hour: 16, admitted: 1 }, { hour: 17, admitted: 0 }, { hour: 18, admitted: 2 }, { hour: 19, admitted: 0 }, { hour: 20, admitted: 0 },
      { hour: 21, admitted: 0 }, { hour: 22, admitted: 0 }, { hour: 23, admitted: 0 }, { hour: 0, admitted: 1 },
    ]);
    expect(s.gate.byHour.reduce((n, h) => n + h.admitted, 0)).toBe(s.gate.admitted);
  });

  it("add-ons: sold → on cards → used → unused, pass credits included", () => {
    expect(s.addons).toEqual([
      { itemKey: "dj", label: "DJ on Track", sold: 1, loadedToCards: 0, used: 0, unused: 1 },
      { itemKey: "movie-night", label: "Movie Night", sold: 2, loadedToCards: 1, used: 0, unused: 1 },
      { itemKey: "go-karting", label: "Go-Karting ride", sold: 3, loadedToCards: 1, used: 1, unused: 1 },
    ]);
    // What happened to the credits on cards: a use, its refund and a second use is ONE use.
    expect(s.extras.cardCredits).toEqual([
      { itemKey: "go-karting", label: "Go-Karting ride", used: 0, left: 1 },
      { itemKey: "movie-night", label: "Movie Night", used: 1, left: 0 },
    ]);
  });

  it("wallet: loaded + complimentary − spent + refunded (+ adjustments, transfers net 0) = unspent = the cards' cash", async () => {
    expect(s.wallet).toMatchObject({ cardsIssued: 3, cardFees: 50, loaded: 1800, complimentary: 100, spent: 485, refunded: 300, unspent: 1735 });
    expect(s.extras.adjustments).toBe(20);
    expect(s.wallet.loaded + s.wallet.complimentary - s.wallet.spent + s.wallet.refunded + s.extras.adjustments).toBe(s.wallet.unspent);
    const balances = await repo.festival.balances.listByListing(L);
    expect(sum(balances.filter((b) => b.purse === CASH_PURSE), (b) => b.balance)).toBe(s.wallet.unspent);
    const transfers = (await repo.festival.ledger.listByListing(L, { purse: CASH_PURSE, types: ["transfer_in", "transfer_out"] })).reduce((n, l) => n + l.amount, 0);
    expect(transfers).toBe(0);
    expect(s.wallet.byMethod).toEqual([
      { method: "cash", amount: 500, count: 1 },
      { method: "upi", amount: 300, count: 1 },
      { method: "card", amount: 1000, count: 1 },
      { method: "complimentary", amount: 100, count: 1 },
    ]);
    expect(s.wallet.byDay.slice(0, 2)).toEqual([{ day: D1, label: "Day 1", loaded: 800, spent: 335 }, { day: D2, label: "Day 2", loaded: 1000, spent: 150 }]);
    expect(sum(s.wallet.byDay, (d) => d.loaded)).toBe(s.wallet.loaded);
    expect(sum(s.wallet.byDay, (d) => d.spent)).toBe(s.wallet.spent);
  });

  it("item credits never leak into money", async () => {
    // 7 item-purse rows exist (loads, uses, a refund, a transfer pair). Had any been summed as rupees the totals above would be off by whole units.
    const itemRows = (await repo.festival.ledger.listByListing(L)).filter((l) => l.purse !== CASH_PURSE);
    expect(itemRows.length).toBe(7);
    expect(itemRows.some((l) => l.type === "refund")).toBe(true);
    const cashOnly = (await repo.festival.ledger.listByListing(L, { purse: CASH_PURSE })).reduce((n, l) => n + l.amount, 0);
    expect(s.wallet.unspent).toBe(cashOnly);
    expect(s.wallet.refunded).toBe(300); // not 301
    expect(sum(s.booths, (b) => b.revenue)).toBe(185);
    expect(s.booths.find((b) => b.boothId === B.movie)).toMatchObject({ charges: 0, revenue: 0, topups: 0 });
  });

  it("booths: charges, revenue net of refunds (credited to the booth that charged), top-ups, admits, top items", () => {
    const by = Object.fromEntries(s.booths.map((b) => [b.boothId, b]));
    expect(s.booths.map((b) => b.boothId)).toEqual([B.gate, B.desk, B.topup, B.food, B.chai, B.movie, B.kart]);
    expect(by[B.gate]).toMatchObject({ name: "Main Gate", type: "gate", charges: 0, revenue: 0, topups: 0, admits: 4 });
    expect(by[B.topup]).toMatchObject({ charges: 0, revenue: 0, topups: 1800, admits: 0 });
    expect(by[B.desk]).toMatchObject({ topups: 0 }); // a complimentary top-up is not money
    // Pav Bhaji was refunded in full, so it drops out of the top items.
    expect(by[B.food]).toMatchObject({ charges: 2, revenue: 150, topItems: [{ name: "Paneer Tikka Roll", qty: 1, revenue: 150 }] });
    expect(by[B.chai]).toMatchObject({ charges: 2, revenue: 35, topItems: [{ name: "Custom amount", qty: 1, revenue: 35 }] });
    expect(by[B.movie].admits).toBe(1); // used, refunded, used again
    expect(by[B.kart].admits).toBe(1); // straight from the QR
  });

  it("staff handover: money by method per operator and booth, counter sales included, complimentary apart", () => {
    expect(s.operators).toEqual([
      { operatorId: desk.id, operatorName: "Desk & top-up (demo)", boothId: null, boothName: null, cash: 700, upi: 0, card: 0, complimentary: 150, counterSales: 700, count: 3 },
      { operatorId: desk.id, operatorName: "Desk & top-up (demo)", boothId: B.desk, boothName: "Box Office", cash: 50, upi: 150, card: 0, complimentary: 100, counterSales: 150, count: 3 },
      { operatorId: desk.id, operatorName: "Desk & top-up (demo)", boothId: B.topup, boothName: "Recharge Counter", cash: 500, upi: 300, card: 0, complimentary: 0, counterSales: 0, count: 2 },
      { operatorId: owner.id, operatorName: expect.any(String), boothId: B.topup, boothName: "Recharge Counter", cash: 0, upi: 0, card: 1000, complimentary: 0, counterSales: 0, count: 1 },
    ]);
    // 1800 loaded + 50 card fees + 850 taken for counter sales (one of them cancelled later).
    expect(sum(s.operators, (o) => o.cash + o.upi + o.card)).toBe(2700);
    // Complimentary: ₹100 of top-ups and one ₹150 ticket given away. Neither is in the money above.
    expect(sum(s.operators, (o) => o.complimentary)).toBe(s.wallet.complimentary + 150);
  });
});

describe("festivalStats: one day", () => {
  it("Day 1", async () => {
    const s = await festivalStats(L, { day: D1 }, NOW);
    reconciles(s);
    expect(s.day).toBe(D1);
    expect(s.sales).toMatchObject({ revenue: 999.99, orders: 3, online: 299.99, counter: 700 });
    expect(s.sales.byItem.map((i) => [i.itemKey, i.qty, i.revenue])).toEqual([["entry", 4, 471.42], ["go-karting", 2, 400], ["dj", 1, 128.57]]);
    expect(s.sales.byDay).toHaveLength(4); // the series always covers every day
    // The 12:15 AM arrival came in on a Day 1 ticket.
    expect(s.gate).toMatchObject({ admitted: 3, expected: 5 });
    expect(s.gate.byHour.filter((h) => h.admitted)).toEqual([{ hour: 18, admitted: 2 }, { hour: 0, admitted: 1 }]);
    expect(s.gate.byHour).toHaveLength(7);
    expect(s.addons).toEqual([
      { itemKey: "dj", label: "DJ on Track", sold: 1, loadedToCards: 0, used: 0, unused: 1 },
      { itemKey: "movie-night", label: "Movie Night", sold: 0, loadedToCards: 0, used: 0, unused: 0 },
      { itemKey: "go-karting", label: "Go-Karting ride", sold: 2, loadedToCards: 0, used: 1, unused: 1 },
    ]);
    // Unspent under a day filter is what was on cards when that day ended.
    expect(s.wallet).toMatchObject({ cardsIssued: 1, cardFees: 50, loaded: 800, complimentary: 100, spent: 335, refunded: 60, unspent: 625 });
    expect(s.booths.find((b) => b.boothId === B.food)).toMatchObject({ charges: 1, revenue: 240 });
    expect(s.booths.find((b) => b.boothId === B.chai)).toMatchObject({ charges: 2, revenue: 35 });
    expect(s.operators.map((o) => [o.boothId, o.cash, o.upi, o.card, o.complimentary, o.counterSales])).toEqual([[null, 550, 0, 0, 150, 550], [B.desk, 50, 0, 0, 100, 0], [B.topup, 500, 300, 0, 0, 0]]);
  });

  it("Day 2: a refund of yesterday's charge lands on the day it was given, against the booth that charged", async () => {
    const s = await festivalStats(L, { day: D2 }, NOW);
    reconciles(s);
    expect(s.sales).toMatchObject({ revenue: 450.01, orders: 2 });
    expect(s.gate).toMatchObject({ admitted: 1, expected: 3 });
    expect(s.gate.byHour).toEqual([{ hour: 16, admitted: 1 }]);
    expect(s.wallet).toMatchObject({ cardsIssued: 2, cardFees: 0, loaded: 1000, complimentary: 0, spent: 150, refunded: 240, unspent: 1735 });
    expect(s.booths.find((b) => b.boothId === B.food)).toMatchObject({ charges: 1, revenue: -90 });
    expect(s.addons.find((a) => a.itemKey === "movie-night")).toEqual({ itemKey: "movie-night", label: "Movie Night", sold: 1, loadedToCards: 1, used: 0, unused: 0 });
    expect(s.extras.cardCredits).toEqual([{ itemKey: "movie-night", label: "Movie Night", used: 1, left: 0 }]);
  });

  it("agrees, day by day, with the staff portal's own handover()", async () => {
    const ctx = (await resolveOpsContext(owner, L))!;
    const key = (o: { operatorId: string; boothId: string | null }) => `${o.operatorId}|${o.boothId ?? ""}`;
    for (const day of [D1, D2, "2026-12-25"]) {
      const mine = (await festivalStats(L, { day }, NOW)).operators;
      const theirs = await handover(ctx, day, NOW);
      expect([...mine].sort((a, b) => key(a).localeCompare(key(b)))).toEqual([...theirs].sort((a, b) => key(a).localeCompare(key(b))));
    }
  });

  it("the days add up to the event; a bad or empty day means the whole event", async () => {
    const all = await festivalStats(L, {}, NOW);
    const each = await Promise.all(all.days.map((d) => festivalStats(L, { day: d.day }, NOW)));
    for (const f of ["loaded", "complimentary", "spent", "refunded", "cardFees", "cardsIssued"] as const) expect(sum(each, (s) => s.wallet[f])).toBe(all.wallet[f]);
    expect(each.reduce((n, s) => n + s.gate.admitted, 0)).toBe(all.gate.admitted);
    expect(sum(each, (s) => sum(s.operators, (o) => o.cash + o.upi + o.card))).toBe(2700);
    expect(parseDay("23-12-2026")).toBeNull();
    expect((await festivalStats(L, { day: "nonsense" }, NOW)).sales.revenue).toBe(1950);
    expect((await festivalStats(L, { day: "2026-12-30" }, NOW)).sales).toMatchObject({ revenue: 0, orders: 0 });
  });

  it("an event with nothing yet is all zeroes, with its items and booths listed", async () => {
    const empty = hideMoney(await festivalStats(L, { day: "2026-12-26" }, NOW));
    expect(empty.wallet).toMatchObject({ loaded: 0, spent: 0, unspent: 0 });
    expect(empty.booths).toHaveLength(7);
    expect(empty.addons).toHaveLength(3);
  });
});

describe("hideMoney", () => {
  it("zeroes every rupee figure and keeps the counts", async () => {
    const s = hideMoney(await festivalStats(L, {}, NOW));
    expect(s.sales).toMatchObject({ revenue: 0, online: 0, counter: 0, orders: 5 });
    expect(s.sales.byItem.map((i) => [i.qty, i.revenue, i.online, i.counter])).toEqual([[6, 0, 0, 0], [2, 0, 0, 0], [1, 0, 0, 0], [1, 0, 0, 0], [1, 0, 0, 0]]);
    expect(s.wallet).toMatchObject({ cardsIssued: 3, cardFees: 0, loaded: 0, complimentary: 0, spent: 0, refunded: 0, unspent: 0 });
    expect(s.gate).toMatchObject({ admitted: 4, expected: 10 });
    expect(s.booths.find((b) => b.boothId === B.food)).toMatchObject({ charges: 2, revenue: 0, gst: 0, topItems: [{ name: "Paneer Tikka Roll", qty: 1, revenue: 0 }] });
    expect(s.operators.every((o) => o.cash + o.upi + o.card + o.complimentary + o.counterSales === 0)).toBe(true);
    // Nothing with a rupee value is left anywhere in the payload.
    expect(JSON.stringify(s)).not.toMatch(/"(revenue|gst|amount|loaded|spent|cash|upi|unspent)":[1-9]/);
  });
});

describe("festivalAudit", () => {
  it("is one newest-first timeline of ledger rows, redemptions, events and counter sales", async () => {
    const rows = await festivalAudit(L, { limit: 500 });
    // 21 ledger rows + 6 redemptions + 2 events (a `sale` event is shown once, as its counter sale) + 4 counter sales.
    expect(rows).toHaveLength(33);
    expect(rows.map((r) => r.at)).toEqual([...rows.map((r) => r.at)].sort((a, b) => new Date(b).getTime() - new Date(a).getTime()));
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    const summary = (kind: string, n = 0) => rows.filter((r) => r.kind === kind).reverse()[n]?.summary;
    expect(summary("charge")).toBe("Charged ₹240 · 2 × Pav Bhaji");
    expect(summary("charge", 2)).toBe("Charged ₹35");
    expect(summary("topup", 1)).toBe("Topped up ₹300 · UPI");
    expect(summary("comp_topup")).toBe("Complimentary top-up ₹100");
    expect(summary("card_fee")).toBe("Card fee ₹50 · Cash");
    expect(summary("admit")).toBe("Admitted 2 · Entry · Day 1");
    expect(summary("load_card")).toBe("Loaded 1 × Movie Night · Day 2 onto card");
    expect(summary("use")).toBe("Used 1 × Go-Karting ride · Day 1 from the ticket QR");
    expect(summary("credit_use")).toBe("Used 1 × Movie Night · Day 2 from card");
    expect(summary("setup.prices")).toBe("Price changed: DJ on Track · Day 3 ₹200 → ₹250");
    expect(summary("card_replaced")).toBe("Card replaced: AA11BB22 → CC33DD44");
    expect(summary("sale")).toBe("Counter sale ₹550 · Cash · 1 × Entry · Day 1, 2 × Go-Karting ride · Day 1");
    expect(summary("adjust")).toBe("Balance adjusted +₹20");
    const refunds = rows.filter((r) => r.kind === "refund").map((r) => [r.summary, r.amount]);
    expect(refunds).toContainEqual(["Refunded ₹240 · 2 × Pav Bhaji", 240]);
    // Units of an item purse are never reported as an amount.
    expect(refunds).toContainEqual(["Gave back 1 × Movie Night · Day 2", null]);
    expect(rows.filter((r) => ["credit_load", "credit_use", "admit", "load_card", "use"].includes(r.kind)).every((r) => r.amount === null)).toBe(true);
    const charge = rows.find((r) => r.summary === "Charged ₹240 · 2 × Pav Bhaji")!;
    expect(charge).toMatchObject({ amount: -240, boothName: "Food Court 1", operatorName: "Food person", cardUid: "AA11BB22", bookingCode: b1.code });
    expect(rows.find((r) => r.kind === "comp_topup")).toMatchObject({ note: "Sponsor guest", method: "complimentary", operatorName: "Desk & top-up (demo)" });
  });

  it("filters by day, type, booth and operator", async () => {
    const all = await festivalAudit(L, { limit: 500 });
    const kinds = async (f: Parameters<typeof festivalAudit>[1]) => (await festivalAudit(L, { limit: 500, ...f })).map((r) => r.kind).sort();
    expect(await kinds({ kind: "charges" })).toEqual(["charge", "charge", "charge", "charge"]);
    expect(await kinds({ kind: "refunds" })).toEqual(["refund", "refund", "refund"]);
    expect(await kinds({ kind: "admissions" })).toEqual(["admit", "admit", "admit"]);
    expect(await kinds({ kind: "sales" })).toEqual(["sale", "sale", "sale", "sale"]);
    expect((await festivalAudit(L, { kind: "sales", day: D2 })).map((r) => r.summary)).toEqual(["Counter sale ₹150 · Cash · 1 × Entry · Day 2 · later cancelled", "Counter sale ₹150 · UPI · 1 × Entry · Day 2"]);
    expect(await kinds({ kind: "setup" })).toEqual(["setup.prices"]);
    expect(await kinds({ kind: "topup" })).toEqual(["topup", "topup", "topup"]);
    expect(await kinds({ kind: "credits" })).toEqual(["credit_load", "credit_load", "credit_use", "credit_use", "load_card", "load_card", "use"]);
    expect(await kinds({ boothId: B.chai })).toEqual(["charge", "charge", "refund"]);
    expect(await kinds({ boothId: B.desk, kind: "sales" })).toEqual(["sale"]);
    expect(await kinds({ operatorId: gate.id })).toEqual(["admit", "admit", "admit"]);
    expect(await kinds({ operatorId: owner.id })).toEqual(["adjust", "setup.prices", "topup"]);
    const day1 = await festivalAudit(L, { limit: 500, day: D1 });
    expect(day1.length).toBeGreaterThan(0);
    expect(day1.length).toBeLessThan(all.length);
    expect(day1.some((r) => r.summary.startsWith("Card replaced"))).toBe(false);
    expect((await kinds({ day: D2, kind: "sales" })).length).toBe(2);
  });

  it("searches by card number, booking code and guest phone", async () => {
    const byCard = await festivalAudit(L, { q: "ee55-ff66", limit: 500 });
    expect(byCard.map((r) => r.kind).sort()).toEqual(["adjust", "charge", "credit_load", "load_card", "topup"]);
    const byCode = await festivalAudit(L, { q: `local:${b3.code.toLowerCase()}`, limit: 500 });
    expect(byCode.map((r) => r.kind).sort()).toEqual(["admit", "sale", "use"]);
    // Riya's phone finds her booking and both of her cards (the replaced one and the new one).
    const byPhone = await festivalAudit(L, { q: riya.phone, limit: 500 });
    expect(new Set(byPhone.map((r) => r.cardUid).filter(Boolean))).toEqual(new Set(["AA11BB22", "CC33DD44"]));
    expect(byPhone.every((r) => r.bookingCode === b1.code)).toBe(true);
    expect(await festivalAudit(L, { q: "ZZZZ9999" })).toEqual([]);
  });

  it("pages without gaps or repeats", async () => {
    const all = await festivalAudit(L, { limit: 500 });
    const pages = [await festivalAudit(L, { limit: 10, offset: 0 }), await festivalAudit(L, { limit: 10, offset: 10 }), await festivalAudit(L, { limit: 10, offset: 20 }), await festivalAudit(L, { limit: 10, offset: 30 })];
    expect(pages.map((p) => p.length)).toEqual([10, 10, 10, 3]);
    expect(pages.flat().map((r) => r.id)).toEqual(all.map((r) => r.id));
  });

  it("without money: no amounts and no rupees in the text", async () => {
    const rows = await festivalAudit(L, { limit: 500, money: false });
    expect(rows).toHaveLength(33);
    expect(rows.every((r) => r.amount === null && !r.summary.includes("₹"))).toBe(true);
    expect(rows.map((r) => r.summary)).toEqual(expect.arrayContaining(["Charged · 2 × Pav Bhaji", "Topped up · UPI", "Price changed: DJ on Track · Day 3", "Moved balance to the replacement card"]));
  });
});

describe("CSV exports", () => {
  const parse = (csv: string) => csv.split("\n").map((line) => line.slice(1, -1).split('","'));

  it("ledger: one row per entry, money and credits in separate columns", async () => {
    const rows = parse(await festivalExportCsv(L, "ledger"));
    expect(rows[0].slice(0, 6)).toEqual(["Time (IST)", "Day", "Type", "Card", "Money (₹)", "Credits (units)"]);
    expect(rows).toHaveLength(22);
    expect(rows[1].slice(0, 5)).toEqual(["2026-12-23 16:30:00", D1, "card_fee", "AA11BB22", "0"]);
    const credit = rows.find((r) => r[2] === "credit_load")!;
    expect([credit[4], credit[5], credit[6]]).toEqual(["", "1", "Movie Night · Day 2"]);
    expect(parse(await festivalExportCsv(L, "ledger", { day: D1 }))).toHaveLength(10);
  });

  it("admissions, sales lines and the handover sheet", async () => {
    const adm = parse(await festivalExportCsv(L, "admissions"));
    expect(adm).toHaveLength(4);
    // Tags is the last column of every export with a guest on the row (Riya has none yet).
    expect(adm[0].slice(-3)).toEqual(["Admitted with", "Card", "Tags"]);
    expect(adm[1]).toEqual(["2026-12-23 18:45:00", D1, "2", "Entry · Day 1", "Main Gate", "Gate staff (demo)", b1.code, "Riya", riya.phone, "Ticket QR", "", ""]);
    expect(parse(await festivalExportCsv(L, "admissions", { day: D1 }))).toHaveLength(3);

    const sales = parse(await festivalExportCsv(L, "sales"));
    expect(sales).toHaveLength(10); // 9 lines over 5 bookings
    expect(sales[0]).toContain("Value after discount");
    expect(sales[1].slice(0, 4)).toEqual([b1.code, "2026-12-01 10:00:00", "Online", "Online"]);
    expect(sales[0].at(-1)).toBe("Tags");
    expect(sales[1].slice(7)).toEqual(["Entry · Day 1", "entry", "Day 1", "2", "100", "171.42", "", ""]);
    expect(sales.slice(1).reduce((n, r) => n + Math.round(Number(r[12]) * 100), 0)).toBe(195000);
    const noMoney = parse(await festivalExportCsv(L, "sales", { money: false }));
    expect(noMoney[0]).not.toContain("Unit price");
    expect(noMoney[1]).toHaveLength(13);

    const hand = parse(await festivalExportCsv(L, "handover", {}, NOW));
    expect(hand[0]).toEqual(["Operator", "Booth", "Cash", "UPI", "Card", "Total to hand over", "Complimentary given", "Of which counter sales", "Transactions"]);
    expect(hand.at(-1)).toEqual(["Total", "", "1250", "450", "1000", "2700", "250", "850", "9"]);
    await expect(festivalExportCsv(L, "ledger", { money: false })).rejects.toMatchObject({ status: 403 });
    await expect(festivalExportCsv(L, "handover", { money: false })).rejects.toMatchObject({ status: 403 });
  });
});

describe("who may see the stats", () => {
  const member = async (scope: string[] | null) => {
    const u = await makeUser();
    await repo.members.insert({ id: newId("hm"), hostId: D.hostId, userId: u.id, phone: u.phone, name: "Manager", role: "manager", status: "active", invitedBy: D.ownerUserId, createdAt: NOW.toISOString(), scope });
    return u;
  };
  const hostCtx = async (u: User, hostId: string = D.hostId) => (await resolveHostContext(u, hostId)) as HostContext;

  it("host console: the owner sees money; an in-scope manager gets counts only; out of scope is forbidden", async () => {
    const asOwner = await hostFestivalStats(await hostCtx(owner), L, {}, NOW);
    expect(asOwner.money).toBe(true);
    expect(asOwner.stats.sales.revenue).toBe(1950);
    expect((await hostFestivalAudit(await hostCtx(owner), L, { kind: "charges" })).rows[0].amount).toBe(-150);

    const manager = await hostCtx(await member([L]));
    const asManager = await hostFestivalStats(manager, L, {}, NOW);
    expect(asManager.money).toBe(false);
    expect(asManager.stats.sales).toMatchObject({ revenue: 0, orders: 5 });
    expect(asManager.stats.wallet.unspent).toBe(0);
    expect(asManager.stats.gate.admitted).toBe(4);
    expect((await hostFestivalAudit(manager, L, { kind: "charges" })).rows.every((r) => r.amount === null && !r.summary.includes("₹"))).toBe(true);
    await expect(hostFestivalExport(manager, L, "ledger")).rejects.toMatchObject({ status: 403 });
    await expect(hostFestivalExport(manager, L, "handover")).rejects.toMatchObject({ status: 403 });
    expect(await hostFestivalExport(manager, L, "admissions")).toContain("Main Gate");

    const outsider = await hostCtx(await member(["l_mumbai_09"]));
    await expect(hostFestivalStats(outsider, L, {}, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(hostFestivalAudit(outsider, L)).rejects.toMatchObject({ status: 403 });
    await expect(hostFestivalExport(outsider, L, "sales")).rejects.toMatchObject({ status: 403 });
  });

  it("host console: another host's owner, and a listing that isn't a festival, get 404", async () => {
    const other = await makeUser();
    await repo.members.insert({ id: newId("hm"), hostId: "h_mumbai_3", userId: other.id, phone: other.phone, name: "Other", role: "owner", status: "active", invitedBy: null, createdAt: NOW.toISOString(), scope: null });
    const ctx = await hostCtx(other, "h_mumbai_3");
    expect(ctx.isOwner && ctx.scope === null && ctx.host.id === "h_mumbai_3").toBe(true); // `inScope` alone would let them in
    await expect(hostFestivalStats(ctx, L, {}, NOW)).rejects.toMatchObject({ status: 404 });
    await expect(hostFestivalAudit(ctx, L)).rejects.toMatchObject({ status: 404 });
    const plain = (await repo.listings.listByHost(D.hostId)).find((l) => l.id !== L)!;
    await expect(hostFestivalStats(await hostCtx(owner), plain.id, {}, NOW)).rejects.toMatchObject({ status: 404 });
  });

  it("staff portal: needs the `stats` permission; host managers still don't see money there", async () => {
    // Desk staff were given `stats` by the organiser; gate staff were not.
    const asDesk = await opsFestivalStats(desk, L, { day: D1 }, NOW);
    expect(asDesk.money).toBe(true);
    expect(asDesk.stats.wallet.loaded).toBe(800);
    await expect(opsFestivalStats(gate, L, {}, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(opsFestivalStats(food, L, {}, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(opsFestivalStats(await makeUser(), L, {}, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(opsFestivalStats(await member(["l_mumbai_09"]), L, {}, NOW)).rejects.toMatchObject({ status: 403 });

    expect((await opsFestivalStats(owner, L, {}, NOW)).stats.sales.revenue).toBe(1950);
    const asManager = await opsFestivalStats(await member([L]), L, {}, NOW);
    expect(asManager.money).toBe(false);
    expect(asManager.stats.sales).toMatchObject({ revenue: 0, orders: 5 });
  });
});

/**
 * Entry on the card (how the Winter Carnival really runs), driven through the real staff-portal services.
 * Last in the file: it switches the event over (`applyWinterCarnivalSetup`) and adds to it, on Day 3,
 * where the classic scenario above has only Sam's pass expected and nobody in yet.
 *
 *   B9 online  Meera (tagged VIP)  2 × Entry D3 (₹100 each), both put on a card at the box office
 *   Gate (Day 3): tap 1 person · tap 1 more · that second tap refunded · tap 1 again  →  2 people in by card
 */
describe("entry on the card", () => {
  const D3 = "2026-12-25";
  const S3 = D.sessionIds[2];
  const DAY3 = (hhmm: string) => new Date(`${D3}T${hhmm}:00+05:30`);
  let seq = 0;
  const idem = () => `stats-card-${process.pid}-${++seq}-${newId("k")}`.slice(0, 60);
  let before: FestivalStatsResult;
  let beforeAll3: FestivalStatsResult;
  let meera: User;
  let b9: Booking;
  let uid: string;

  beforeAll(async () => {
    before = await festivalStats(L, {}, NOW);
    beforeAll3 = await festivalStats(L, { day: D3 }, NOW);
    expect(await applyWinterCarnivalSetup(rootDb(), "card")).not.toHaveLength(0);
    const deskCtx = (await resolveOpsContext(desk, L))!;
    const gateCtx = (await resolveOpsContext(gate, L))!;
    const ownerCtx = (await resolveOpsContext(owner, L))!;

    meera = await makeUser({ name: "Meera", phone: "9844444444" });
    await repo.discounts.tags.add({ hostId: D.hostId, phone: meera.phone, tag: "vip", name: null, createdAt: NOW.toISOString() }, null);
    b9 = await book(meera, [item(T.entry[2], S3, "Entry · Day 3", 2, 100)], { paymentRef: "pay_9", createdAt: at("2026-12-05", "10:00") });
    await ensureEntitlements(b9.id);

    uid = "MM99NN00";
    await issueCard(deskCtx, OpsIssueCardSchema.parse({ uid, boothId: B.desk, bookingId: b9.id, loadCredits: [{ entitlementId: `ent_${b9.id}_0`, qty: 2 }], expectedTotal: 0, version: await repo.listings.opsVersion(L), idempotencyKey: idem() }), DAY3("17:50"));
    const tap = (hhmm: string) => takeCredit(gateCtx, uid, { boothId: B.gate, qty: 1, idempotencyKey: idem() }, DAY3(hhmm));
    await tap("18:00");
    await tap("18:05");
    const [second] = await repo.festival.ledger.listByListing(L, { types: ["credit_use"], limit: 1 });
    await refundEntry(ownerCtx, second.id, { note: "Tapped twice by mistake", idempotencyKey: idem() }, DAY3("18:06"));
    await tap("18:10");
  }, 60_000);

  it("a gate tap is an admission, net of its refund; the day is the entry's day", async () => {
    const s = await festivalStats(L, { day: D3 }, NOW);
    reconciles(s);
    expect(beforeAll3.gate).toMatchObject({ admitted: 0, expected: 1, byCard: 0, loadedOnCards: 0 });
    expect(s.gate).toMatchObject({ admitted: 2, expected: 3, byCard: 2, loadedOnCards: 2 });
    expect(s.gate.byHour).toEqual([{ hour: 18, admitted: 2 }]);
    expect(s.gate.byDay.find((d) => d.day === D3)).toEqual({ day: D3, label: "Day 3", admitted: 2, expected: 3, byCard: 2, loadedOnCards: 2 });
    // Once entry is on cards, every day carries the two numbers.
    expect(s.gate.byDay.find((d) => d.day === D1)).toMatchObject({ admitted: 3, byCard: 0, loadedOnCards: 0 });
    expect(s.booths.find((b) => b.boothId === B.gate)!.admits).toBe(2);

    const all = await festivalStats(L, {}, NOW);
    expect(all.gate.admitted).toBe(before.gate.admitted + 2);
    expect(all.gate.expected).toBe(before.gate.expected + 2);
    expect(all.gate).toMatchObject({ byCard: 2, loadedOnCards: 2 });
    expect(all.gate.byHour.reduce((n, h) => n + h.admitted, 0)).toBe(all.gate.admitted);
    const each = await Promise.all(all.days.map((d) => festivalStats(L, { day: d.day }, NOW)));
    expect(each.reduce((n, x) => n + x.gate.admitted, 0)).toBe(all.gate.admitted);
  });

  it("entry on cards is not an add-on", async () => {
    const all = await festivalStats(L, {}, NOW);
    expect(all.addons).toEqual(before.addons);
    expect(all.extras.cardCredits).toEqual(before.extras.cardCredits);
    expect(all.extras.cardCredits.some((c) => c.itemKey === "entry")).toBe(false);
  });

  it("activity log: entry by card is an admission, putting it on a card is a credit, with the guest's tags", async () => {
    const adm = await festivalAudit(L, { day: D3, kind: "admissions", limit: 500 });
    expect(adm.map((r) => [r.kind, r.summary, r.amount])).toEqual(Array(3).fill(["entry_tap", "Entry by card · 1 person · Day 3", null]));
    expect(adm[0]).toMatchObject({ boothName: "Main Gate", cardUid: uid, bookingCode: b9.code, memberTags: ["VIP"] });
    // One row for the load, not two: the ticket redemption and the ledger row are the same action.
    expect((await festivalAudit(L, { day: D3, kind: "credits", limit: 500 })).map((r) => [r.kind, r.summary])).toEqual([["entry_load", "Entry put on card · 2 people · Day 3 · ₹100 each"]]);
    expect((await festivalAudit(L, { day: D3, kind: "credits", money: false })).map((r) => r.summary)).toEqual(["Entry put on card · 2 people · Day 3"]);
    expect((await festivalAudit(L, { day: D3, kind: "refunds" })).map((r) => r.summary)).toEqual(["Entry by card reversed · 1 person · Day 3"]);
    // A page of admissions isn't crowded out by other credit uses: one row asked for, one tap returned.
    expect(await festivalAudit(L, { kind: "admissions", limit: 1 })).toHaveLength(1);
    // Rows of guests without tags carry none.
    expect((await festivalAudit(L, { kind: "charges", limit: 500 })).every((r) => r.memberTags === undefined)).toBe(true);
  });

  it("exports: gate taps are admissions, and every guest row carries the guest's tags", async () => {
    const parse = (csv: string) => csv.split("\n").map((line) => line.slice(1, -1).split('","'));
    const adm = parse(await festivalExportCsv(L, "admissions", { day: D3 }));
    // The refunded tap is left out; the two that let someone in are there, by card.
    expect(adm.slice(1)).toEqual([
      ["2026-12-25 18:00:00", D3, "1", "Entry · Day 3", "Main Gate", "Gate staff (demo)", b9.code, "Meera", meera.phone, "Tap card", uid, "VIP"],
      ["2026-12-25 18:10:00", D3, "1", "Entry · Day 3", "Main Gate", "Gate staff (demo)", b9.code, "Meera", meera.phone, "Tap card", uid, "VIP"],
    ]);
    expect(parse(await festivalExportCsv(L, "admissions"))).toHaveLength(1 + 3 + 2);

    const sales = parse(await festivalExportCsv(L, "sales", { day: D3 }));
    expect(sales.find((r) => r[0] === b9.code)!.at(-1)).toBe("VIP");
    expect(sales.filter((r) => r[0] !== b9.code && r[0] !== "Booking").every((r) => r.at(-1) === "")).toBe(true);

    const ledger = parse(await festivalExportCsv(L, "ledger", { day: D3 }));
    expect(ledger[0].at(-1)).toBe("Tags");
    const mine = ledger.filter((r) => r[3] === uid);
    expect(mine.map((r) => r[2]).sort()).toEqual(["credit_load", "credit_use", "credit_use", "credit_use", "refund"]);
    expect(mine.every((r) => r.at(-1) === "VIP")).toBe(true);
  });
});

describe("one add-on with a different name each day (a film per evening)", () => {
  const films = ["Movie: Kabhi Khushi Kabhi Gham", "Movie: Yeh Jawani hai Dewani", "Movie: Zindagi Na Milegi Dobara", "Movie: Hera Pheri"];
  let before: FestivalStatsResult;

  beforeAll(async () => {
    before = await festivalStats(L, {}, NOW);
    for (const [i, id] of T.movie.entries()) await repo.listings.updateTicketType(id, { name: films[i] });
    await book(riya, [item(T.movie[3], D.sessionIds[3], `${films[3]} · Day 4`, 3, 250)], { paymentRef: "pay_films", createdAt: at("2026-12-03", "10:00") });
  });

  it("sales: a row per film, adding up to the same total", async () => {
    const s = await festivalStats(L, {}, NOW);
    reconciles(s);
    expect(s.sales.byItem.filter((i) => i.itemKey === "movie-night").map((i) => [i.name, i.qty, i.revenue])).toEqual([[films[3], 3, 750], [films[1], 1, 214.28]]);
    expect(s.sales.revenue).toBe(before.sales.revenue + 750);
    // Entry goes by one name every day, so it stays one row.
    expect(s.sales.byItem.filter((i) => i.kind === "entry")).toHaveLength(1);
  });

  it("add-ons and card credits: each film on its own, pass credits under the credit's name", async () => {
    const s = await festivalStats(L, {}, NOW);
    expect(s.addons.filter((a) => a.itemKey === "movie-night" && a.sold).map((a) => [a.label, a.sold, a.loadedToCards, a.used, a.unused])).toEqual([[films[1], 1, 1, 0, 0], [films[3], 3, 0, 0, 3], ["Movie Night", 1, 0, 0, 1]]);
    expect(s.extras.cardCredits.filter((c) => c.itemKey === "movie-night")).toEqual([{ itemKey: "movie-night", label: films[1], used: 1, left: 0 }]);
  });

  it("one day shows that day's film, and the wallet ledger names it", async () => {
    const s = await festivalStats(L, { day: D2 }, NOW);
    expect(s.sales.byItem.filter((i) => i.itemKey === "movie-night").map((i) => i.name)).toEqual([films[1]]);
    const csv = await festivalExportCsv(L, "ledger");
    expect(csv).toContain(`${films[1]} · Day 2`);
    expect(csv).not.toContain(films[3]);
  });
});
