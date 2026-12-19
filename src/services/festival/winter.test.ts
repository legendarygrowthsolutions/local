import { beforeAll, describe, expect, it, vi } from "vitest";
import { CASH_PURSE, itemPurse, OpsChargeSchema, OpsFindGuestSchema, OpsGuestTagSchema, OpsIssueCardSchema, OpsSellSchema, type EntryMode, type HoldRequest, type OpsPermission, type User } from "@/contracts";
import { rootDb } from "@/db/client";
import * as M from "@/db/mappers";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { LOOKUP_HINT } from "@/lib/ops/lookup";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { cancelBooking, holdBooking, payBooking } from "../bookings";
import { ensureEntitlements, resolveOpsContext, type OpsContext } from ".";
import { findGuest, setGuestTag } from "./boxoffice";
import { admit, guestLookup, scanCode } from "./gate";
import { sellAtCounter } from "./sales";
import { opsState } from "./state";

/** A sale input as older devices sent it (no number for a walk-in), past the schema that now refuses it. */
const legacySale = (x: Record<string, unknown>) => x as Parameters<typeof sellAtCounter>[1];
import { blockCard, chargeCard, getCard, issueCard, loadCredits, setCardTag, useCredit } from "./wallet";

/**
 * The tap-card event (`setup: "card"`, how the Winter Carnival ran before it dropped cards): entry is a credit on the tap card, the box office
 * puts what was booked onto the card, the gate and the event stalls take credits and never sell on the tap, and
 * an Event Membership makes its holder a VIP (50% off at every food stall).
 */

const BEFORE = new Date("2026-12-10T12:00:00+05:30");
const DAY1 = new Date("2026-12-23T18:00:00+05:30");
const DAY2 = new Date("2026-12-24T18:00:00+05:30");
const AFTER = new Date("2026-12-28T18:00:00+05:30");
vi.setSystemTime(DAY1);
setupTestDb(DAY1);

const L = D.listingId;
const T = D.tickets;
const B = D.booths;
const [S1, S2, S3, S4] = D.sessionIds;
const FOOD = { momos: "bi_wc_food1_2" };
const CHAI = { chai: "bi_wc_chai_1" };

let owner: OpsContext;
let gate: OpsContext;
let desk: OpsContext;
let stall: OpsContext;

let n = 0;
const key = () => `wk-${process.pid}-${++n}-${newId("k")}`.slice(0, 60);
const phone = () => `96${String(10000000 + ++n).slice(-8)}`;
const uid = () => `WCARD${String(++n).padStart(4, "0")}`;
const version = () => repo.listings.opsVersion(L);
const pick = (...p: [string, number][]) => p.map(([ticketTypeId, qty]) => ({ ticketTypeId, qty }));
const cash = (cardId: string) => repo.festival.balances.get(cardId, CASH_PURSE);
const purses = async (cardId: string) => Object.fromEntries((await repo.festival.balances.listByCard(cardId)).filter((x) => x.balance !== 0).map((x) => [x.purse, x.balance]));
const tagsOf = async (p: string) => (await repo.discounts.tags.forPhone(p, D.hostId)).host;

async function refusal(p: Promise<unknown>): Promise<{ status: number; code: string; message: string; [k: string]: unknown }> {
  try {
    await p;
  } catch (e) {
    const err = e as { status?: number; code?: string; message: string; extra?: Record<string, unknown> };
    if (!err.status) throw e;
    return { status: err.status, code: err.code!, message: err.message, ...err.extra };
  }
  throw new Error("expected the call to be refused");
}

/** Bought on the website before the event: hold, then pay through the test gateway. */
async function buy(user: User, tickets: { ticketTypeId: string; qty: number }[], attendeePhone = user.phone) {
  const req: HoldRequest = { kind: "listing", targetId: L, tickets, attendee: { name: user.name ?? "Guest", phone: attendeePhone, answers: {} } };
  // The clock is the event day; the purchase happens two weeks before (the hold sweep reads the system clock).
  vi.setSystemTime(BEFORE);
  try {
    const held = await holdBooking(user.id, req, BEFORE);
    const r = await payBooking(user.id, held.id, { method: "upi", outcome: "success" }, BEFORE);
    expect(r.outcome).toBe("success");
    return r.booking;
  } finally {
    vi.setSystemTime(DAY1);
  }
}

async function setEntryMode(mode: EntryMode) {
  const l = (await repo.listings.byId(L))!;
  await repo.listings.update(L, { festival: { ...l.festival!, entryMode: mode } });
}

/** A card from the box office for a booking, with every unit the guest holds put on it (or just `load`). */
async function linkCard(bookingId: string, opts: { load?: { entitlementId: string; qty: number }[]; topup?: number } = {}) {
  const guest = await guestLookup(desk, bookingId, DAY1);
  const load = opts.load ?? [...guest.entries, ...guest.addons].filter((e) => e.remaining > 0).map((e) => ({ entitlementId: e.id, qty: e.remaining }));
  const input = OpsIssueCardSchema.parse({ uid: uid(), boothId: B.desk, bookingId, loadCredits: load, topup: opts.topup ? { amount: opts.topup, method: "cash" } : undefined, expectedTotal: opts.topup ?? 0, version: await version(), idempotencyKey: key() });
  return { view: await issueCard(desk, input, DAY1), requestId: input.idempotencyKey };
}

/** A walk-in card with money and no booking. */
async function walletCard(holderPhone = phone(), topup = 1000) {
  const input = OpsIssueCardSchema.parse({ uid: uid(), boothId: B.topup, holderPhone, holderName: "Walk-in", topup: { amount: topup, method: "cash" }, expectedTotal: topup, version: await version(), idempotencyKey: key() });
  return (await issueCard(desk, input, DAY1)).card;
}

/** `useCredit` under a name the React hooks lint rule leaves alone. */
const takeCredits = useCredit;
const tap = (c: OpsContext, cardUid: string, boothId: string, qty?: number, now = DAY1) => takeCredits(c, cardUid, { boothId, ...(qty ? { qty } : {}), idempotencyKey: key() }, now);
const chargeInput = async (boothId: string, items: [string, number][], expectedTotal: number) =>
  OpsChargeSchema.parse({ boothId, items: items.map(([itemId, qty]) => ({ itemId, qty })), expectedTotal, version: await version(), idempotencyKey: key() });

async function staffCtx(permissions: OpsPermission[], boothIds: string[] | null): Promise<OpsContext> {
  const user = await makeUser();
  await repo.festival.staff.insert({ id: newId("es"), listingId: L, phone: user.phone, userId: user.id, name: "Temp staff", boothIds, permissions, status: "active", createdAt: DAY1.toISOString() });
  return (await resolveOpsContext(user, L))!;
}

beforeAll(async () => {
  await seedFestivalDemo(rootDb(), { setup: "card" });
  owner = (await resolveOpsContext((await repo.users.byId(D.ownerUserId))!, L))!;
  gate = (await resolveOpsContext(await makeUser({ phone: D.staff.gate.phone, name: "Gita" }), L))!;
  desk = (await resolveOpsContext(await makeUser({ phone: D.staff.desk.phone, name: "Dev" }), L))!;
  stall = (await resolveOpsContext(await makeUser({ phone: D.staff.booth.phone, name: "Farah" }), L))!;
});

describe("the Event Membership bought on the website", () => {
  it("gives entry on all four days, the bundled credits, and the vip tag once; a tag removed by hand stays removed", async () => {
    const u = await makeUser({ name: "Meera" });
    const b = await buy(u, pick([T.membership, 1]));
    expect(b).toMatchObject({ status: "confirmed", price: { subtotal: 10_000 } });
    const ents = await repo.festival.entitlements.byBooking(b.id);
    expect(ents.filter((e) => e.kind === "entry").map((e) => [e.sessionId, e.itemKey, e.qty, e.source])).toEqual(D.sessionIds.map((s) => [s, "entry", 1, "pass"]));
    expect(ents.filter((e) => e.kind === "addon").map((e) => [e.itemKey, e.sessionId, e.qty]).sort()).toEqual([["go-karting", null, 1], ["movie-night", null, 1]]);
    expect(await tagsOf(u.phone)).toEqual(["vip"]);
    expect((await repo.discounts.tags.listByHost(D.hostId)).filter((t) => t.phone === u.phone)).toHaveLength(1);
    expect((await repo.festival.opsEvents.listByListing(L, { kind: "pass_tags", bookingId: b.id })).length).toBe(1);

    // Reading it again (the box office, a scan) gives nothing twice.
    await ensureEntitlements(b.id);
    expect((await guestLookup(desk, b.id, DAY1)).memberTags).toEqual(["VIP"]);
    expect((await repo.discounts.tags.listByHost(D.hostId)).filter((t) => t.phone === u.phone)).toHaveLength(1);

    // The organiser takes the tag away by hand: later reads don't bring it back.
    await repo.discounts.tags.remove(D.hostId, u.phone, "vip");
    await ensureEntitlements(b.id);
    await guestLookup(desk, b.id, DAY1);
    await findGuest(desk, OpsFindGuestSchema.parse({ query: u.phone }), DAY1);
    expect(await tagsOf(u.phone)).toEqual([]);
  });

  it("is its own product next to the Season Pass, not a tier of it", async () => {
    const u = await makeUser({ name: "Kabir" });
    const b = await buy(u, pick([T.membership, 1], [T.passTier1, 1]));
    expect(b.price.subtotal).toBe(10_500);
  });

  it("cancelling takes back the tag the pass gave, never one given by hand before the purchase", async () => {
    const plain = await makeUser({ name: "Asha" });
    const a = await buy(plain, pick([T.membership, 1]));
    expect(await tagsOf(plain.phone)).toEqual(["vip"]);
    await cancelBooking(plain.id, a.id, BEFORE);
    expect(await tagsOf(plain.phone)).toEqual([]);
    // A read after the cancellation gives nothing back.
    await ensureEntitlements(a.id);
    expect(await tagsOf(plain.phone)).toEqual([]);

    const tagged = await makeUser({ name: "Rohan" });
    await repo.discounts.tags.add({ hostId: D.hostId, phone: tagged.phone, tag: "vip", name: "Rohan", createdAt: BEFORE.toISOString() }, D.ownerUserId);
    const b = await buy(tagged, pick([T.membership, 1]));
    await cancelBooking(tagged.id, b.id, BEFORE);
    expect(await tagsOf(tagged.phone)).toEqual(["vip"]);
  });

  it("two memberships: cancelling one keeps the tag the other still gives", async () => {
    const u = await makeUser({ name: "Twice" });
    const first = await buy(u, pick([T.membership, 1]));
    const second = await buy(u, pick([T.membership, 1]));
    await cancelBooking(u.id, first.id, BEFORE);
    expect(await tagsOf(u.phone)).toEqual(["vip"]);
    await cancelBooking(u.id, second.id, BEFORE);
    expect(await tagsOf(u.phone)).toEqual([]);
  });

  it("booked with another number on the ticket: the tag sits on both, so the card made from the booking gets the VIP price", async () => {
    const u = await makeUser({ name: "Buyer" });
    const attendeePhone = phone();
    const b = await buy(u, pick([T.membership, 1]), attendeePhone);
    expect(await tagsOf(u.phone)).toEqual(["vip"]);
    expect(await tagsOf(attendeePhone)).toEqual(["vip"]);
    const { view } = await linkCard(b.id, { load: [], topup: 500 });
    expect(view.card.holderPhone).toBe(attendeePhone);
    expect(view.memberTags).toEqual(["VIP"]);
    expect(await refusal(chargeCard(stall, view.card.uid, await chargeInput(B.food, [[FOOD.momos, 1]], 100), DAY1))).toMatchObject({ code: "discount_applies", total: 50 });
    await cancelBooking(u.id, b.id, BEFORE);
    expect(await tagsOf(u.phone)).toEqual([]);
    expect(await tagsOf(attendeePhone)).toEqual([]);
  });
});

describe("the box office finds the guest", () => {
  it("by booking code, by the buyer's number, by a number typed on a walk-in sale, and nobody for a new number", async () => {
    const u = await makeUser({ name: "Nisha" });
    const b = await buy(u, pick([T.entry[0], 1], [T.movie[0], 1]));
    const more = await buy(u, pick([T.entry[1], 1]));

    const byCode = await findGuest(desk, OpsFindGuestSchema.parse({ query: `LOCAL:${b.code.toLowerCase()}` }), DAY1);
    expect(byCode).toMatchObject({ by: "code", phone: null, guests: [{ id: b.id }] });
    expect(byCode.guests[0].bookingIds.sort()).toEqual([b.id, more.id].sort()); // both bought at the same moment: any order
    const byPhone = await findGuest(desk, OpsFindGuestSchema.parse({ query: u.phone }), DAY1);
    expect(byPhone).toMatchObject({ by: "phone", phone: u.phone, cards: [] });
    expect(byPhone.guests).toHaveLength(1);
    expect(byPhone.guests[0].bookingIds.sort()).toEqual([b.id, more.id].sort());

    // Two phone-less walk-ins (sold before every walk-in needed a number) share one account; one of them later gives a number when buying more.
    const walk = async (lines: { ticketTypeId: string; qty: number }[], total: number, extra: Record<string, unknown>) =>
      sellAtCounter(desk, legacySale({ boothId: B.desk, lines, method: "cash", expectedTotal: total, version: await version(), idempotencyKey: key(), ...extra }), DAY1);
    const strangerA = await walk(pick([T.entry[0], 1]), 150, { customer: { name: "Stranger A", phone: "" } });
    await walk(pick([T.entry[0], 2]), 300, { customer: { name: "Stranger C", phone: "" } });
    const typed = phone();
    const withNumber = await walk(pick([T.dj[0], 1]), 150, { bookingId: strangerA.bookingId, customer: { name: "Stranger A", phone: typed } });
    const walkIns = await findGuest(desk, OpsFindGuestSchema.parse({ query: typed }), DAY1);
    expect(walkIns.guests).toHaveLength(1);
    expect(walkIns.guests[0]).toMatchObject({ id: withNumber.bookingId, bookingIds: [withNumber.bookingId], name: "Stranger A", phone: typed });

    expect(await findGuest(desk, OpsFindGuestSchema.parse({ query: "9123456780" }), DAY1)).toEqual({ by: "phone", guests: [], cards: [], phone: "9123456780" });
    // A returning walk-in with only a card: no guest, the card.
    const p = phone();
    const loose = await walletCard(p, 200);
    expect(await findGuest(desk, OpsFindGuestSchema.parse({ query: p }), DAY1)).toMatchObject({ guests: [], cards: [{ id: loose.id, cash: 200 }] });
    expect(await refusal(findGuest(desk, OpsFindGuestSchema.parse({ query: "hello" }), DAY1))).toMatchObject({ status: 400 });
    expect(await refusal(findGuest(await staffCtx(["stats"], null), OpsFindGuestSchema.parse({ query: u.phone }), DAY1))).toMatchObject({ status: 403 });
  });

  it("reads the booking ID in every form and the number however it is typed; anything else is told what to type", async () => {
    const u = await makeUser({ name: "Kavya" });
    const b = await buy(u, pick([T.entry[0], 1]));
    expect(b.code).toMatch(/^LCL[A-Z2-9]{6}$/);
    const find = (query: string) => findGuest(desk, OpsFindGuestSchema.parse({ query }), DAY1);
    for (const query of [b.code.toLowerCase(), `LOCAL:${b.code}`, `bk-${b.code}`, `bk_${b.code}`, `https://tonite.in/book/done/bk-${b.code}`, `HTTPS://STAGING.TONITE.IN/ME/BOOKINGS/BK-${b.code}/`, `https://tonite.in/book/done/${b.id}?paid=1`])
      expect(await find(query), query).toMatchObject({ by: "code", phone: null, guests: [{ id: b.id }] });
    for (const query of [`+91 ${u.phone.slice(0, 5)} ${u.phone.slice(5)}`, `0${u.phone}`, `91-${u.phone}`])
      expect(await find(query), query).toMatchObject({ by: "phone", phone: u.phone, guests: [{ id: b.id }] });
    // A well-formed ID that isn't one: nobody, by code.
    expect(await find("LCLZZZZZZ")).toEqual({ by: "code", guests: [], cards: [], phone: null });
    expect(await refusal(find("hello there"))).toMatchObject({ status: 400, message: LOOKUP_HINT });
    expect(await refusal(find(`https://evil.example/${b.code}`))).toMatchObject({ status: 400, message: LOOKUP_HINT });
  });
});

describe("linking a card at the box office", () => {
  it("puts entry for every day and the add-ons on the card, each load recording what the unit cost", async () => {
    // Online at ₹100 a day and ₹250 for the movie, plus Day 3 entry bought at the counter for ₹150.
    const u = await makeUser({ name: "Isha" });
    const pre = await buy(u, pick([T.entry[0], 1], [T.entry[1], 1], [T.movie[0], 1]));
    await sellAtCounter(desk, OpsSellSchema.parse({ boothId: B.desk, bookingId: pre.id, lines: pick([T.entry[2], 1]), method: "cash", expectedTotal: 150, version: await version(), idempotencyKey: key() }), DAY1);
    const { view, requestId } = await linkCard(pre.id);
    expect(view.credits.map((c) => [c.purse, c.balance, c.entry, c.validToday])).toEqual([
      [itemPurse("entry", S1), 1, true, true],
      [itemPurse("movie-night", S1), 1, false, true],
      [itemPurse("entry", S2), 1, true, false],
      [itemPurse("entry", S3), 1, true, false],
    ]);
    const loads = (await repo.festival.ledger.byRequest(L, requestId)).filter((r) => r.type === "credit_load");
    expect(loads.map((r) => [r.purse, r.amount, r.items![0].unitPrice, r.note])).toEqual(expect.arrayContaining([
      [itemPurse("entry", S1), 1, 100, null],
      [itemPurse("entry", S2), 1, 100, null],
      [itemPurse("movie-night", S1), 1, 250, null],
      [itemPurse("entry", S3), 1, 150, null],
    ]));
    expect(loads).toHaveLength(4);
    // Everything is on the card now: a second load can't take more than was bought.
    const guest = await guestLookup(desk, pre.id, DAY1);
    expect([...guest.entries, ...guest.addons].every((e) => e.remaining === 0)).toBe(true);
    expect(await refusal(loadCredits(desk, view.card.uid, { credits: [{ entitlementId: guest.entries[0].id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "not_enough_left", remaining: 0 });
  });

  it("a membership's units go on at ₹0, marked as included in the pass", async () => {
    const u = await makeUser({ name: "Member" });
    const mb = await buy(u, pick([T.membership, 1]));
    const { view, requestId } = await linkCard(mb.id);
    expect(await purses(view.card.id)).toEqual({ [itemPurse("entry", S1)]: 1, [itemPurse("entry", S2)]: 1, [itemPurse("entry", S3)]: 1, [itemPurse("entry", S4)]: 1, "item:movie-night": 1, "item:go-karting": 1 });
    const loads = (await repo.festival.ledger.byRequest(L, requestId)).filter((r) => r.type === "credit_load");
    expect(loads).toHaveLength(6);
    expect(loads.every((r) => r.items![0].unitPrice === 0 && r.note === "Included in pass")).toBe(true);
  });

  it("entry stays off cards when the gate scans the QR (classic mode)", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 1], [T.movie[0], 1]));
    await setEntryMode("qr");
    try {
      const { view } = await linkCard(b.id, { load: [] });
      const [entry, movie] = await ensureEntitlements(b.id);
      expect(await refusal(loadCredits(desk, view.card.uid, { credits: [{ entitlementId: entry.id, qty: 1 }], idempotencyKey: key() }, DAY1))).toMatchObject({ status: 400, code: "not_an_addon" });
      expect((await loadCredits(desk, view.card.uid, { credits: [{ entitlementId: movie.id, qty: 1 }], idempotencyKey: key() }, DAY1)).credits.map((c) => c.itemKey)).toEqual(["movie-night"]);
      expect(await refusal(tap(gate, view.card.uid, B.gate))).toMatchObject({ code: "wrong_booth" });
    } finally {
      await setEntryMode("card");
    }
  });

  it("a counter sale with a card puts the entry just bought on it", async () => {
    const p = phone();
    const card = await walletCard(p, 100);
    const input = OpsSellSchema.parse({ boothId: B.desk, customer: { name: "Walk-in family", phone: p }, lines: pick([T.entry[0], 3], [T.kart[0], 1]), method: "upi", cardUid: card.uid, expectedTotal: 650, version: await version(), idempotencyKey: key() });
    const sold = await sellAtCounter(desk, input, DAY1);
    expect(sold.card!.credits.map((c) => [c.purse, c.balance, c.entry])).toEqual([[itemPurse("entry", S1), 3, true], [itemPurse("go-karting", S1), 1, false]]);
    expect(sold.booking.entries.map((e) => e.remaining)).toEqual([0]);
    const loads = (await repo.festival.ledger.byRequest(L, input.idempotencyKey)).filter((r) => r.type === "credit_load");
    expect(loads.map((r) => [r.purse, r.items![0].unitPrice])).toEqual([[itemPurse("entry", S1), 150], [itemPurse("go-karting", S1), 200]]);
  });
});

describe("the gate taps the card", () => {
  it("takes exactly today's entry credit, once per request, and refuses a card with nothing for today", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 1], [T.entry[1], 1]));
    const { view } = await linkCard(b.id);
    const card = view.card;
    const req = { boothId: B.gate, idempotencyKey: key() };
    const first = await useCredit(gate, card.uid, req, DAY1);
    expect(first.taken).toEqual({ qty: 1, label: "Entry · Day 1", leftToday: 0 });
    expect(first.bought).toBeNull();
    expect(await useCredit(gate, card.uid, req, DAY1)).toEqual(first); // a retry takes nothing more
    expect(await purses(card.id)).toEqual({ [itemPurse("entry", S2)]: 1 });
    expect(await repo.festival.ledger.byRequest(L, req.idempotencyKey)).toMatchObject([{ type: "credit_use", purse: itemPurse("entry", S1), amount: -1, balanceAfter: 0, boothId: B.gate, operatorId: gate.user.id, day: "2026-12-23" }]);
    // Day 2's credit doesn't open the gate on Day 1; it does on Day 2.
    expect(await refusal(tap(gate, card.uid, B.gate))).toMatchObject({ status: 409, code: "no_credit", available: 0, gate: true });
    expect((await tap(gate, card.uid, B.gate, undefined, DAY2)).taken).toEqual({ qty: 1, label: "Entry · Day 2", leftToday: 0 });
    // Not an event day.
    expect(await refusal(tap(gate, card.uid, B.gate, undefined, AFTER))).toMatchObject({ code: "no_credit", message: expect.stringContaining("isn't on today") });
  });

  it("a family on one card: three in on one tap, or one tap each; never more than the card holds", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 3]));
    const one = (await linkCard(b.id)).view.card;
    expect(await refusal(tap(gate, one.uid, B.gate, 4))).toMatchObject({ code: "no_credit", available: 3, asked: 4 });
    expect(await purses(one.id)).toEqual({ [itemPurse("entry", S1)]: 3 });
    expect((await tap(gate, one.uid, B.gate, 3)).taken).toEqual({ qty: 3, label: "Entry · Day 1", leftToday: 0 });

    const v = await makeUser();
    const c = await buy(v, pick([T.entry[0], 3]));
    const other = (await linkCard(c.id)).view.card;
    expect((await tap(gate, other.uid, B.gate)).taken!.leftToday).toBe(2);
    expect((await tap(gate, other.uid, B.gate)).taken!.leftToday).toBe(1);
    expect((await tap(gate, other.uid, B.gate)).taken!.leftToday).toBe(0);
    const rows = (await repo.festival.ledger.listByCard(other.id, 20)).filter((r) => r.type === "credit_use");
    expect(rows.map((r) => [r.boothId, r.day, r.amount])).toEqual([[B.gate, "2026-12-23", -1], [B.gate, "2026-12-23", -1], [B.gate, "2026-12-23", -1]]);
  });

  it("the QR doesn't admit, and the scan sends the guest to the box office", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 2]));
    const scan = await scanCode(gate, { code: b.code, boothId: B.gate }, DAY1);
    expect(scan.verdict).toBe("no_entry_today");
    expect(scan.message).toContain("2 entries for today to collect on a tap card at the Box Office");
    expect(scan.booking!.entryToday).toMatchObject({ sessionId: S1, remaining: 2 });
    const e = scan.booking!.entryToday!;
    expect(await refusal(admit(gate, { entitlementId: e.id, qty: 1, boothId: B.gate, idempotencyKey: key() }, DAY1))).toMatchObject({ status: 409, code: "wrong_booth", message: expect.stringContaining("Box Office") });
    expect((await repo.festival.entitlements.byId(e.id))!.used).toBe(0);
    // On the card now: the scan says so.
    await linkCard(b.id);
    expect(await scanCode(gate, { code: b.code }, DAY1)).toMatchObject({ verdict: "used", message: expect.stringContaining("already on a card") });
  });

  it("with either way in (both): the QR admits what isn't on a card, and a unit on a card is gone from the QR", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 2]));
    await setEntryMode("both");
    try {
      const [e] = await ensureEntitlements(b.id);
      expect((await scanCode(gate, { code: b.code }, DAY1)).verdict).toBe("ok");
      const { view } = await linkCard(b.id, { load: [{ entitlementId: e.id, qty: 1 }] });
      expect(await refusal(admit(gate, { entitlementId: e.id, qty: 2, boothId: B.gate, idempotencyKey: key() }, DAY1))).toMatchObject({ code: "not_enough_left", remaining: 1 });
      expect((await admit(gate, { entitlementId: e.id, qty: 1, boothId: B.gate, idempotencyKey: key() }, DAY1)).verdict).toBe("used");
      expect((await tap(gate, view.card.uid, B.gate)).taken).toMatchObject({ qty: 1, leftToday: 0 });
    } finally {
      await setEntryMode("card");
    }
  });

  it("only gate staff tap at the gate; a blocked card is refused", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 2]));
    const card = (await linkCard(b.id)).view.card;
    expect(await refusal(tap(stall, card.uid, B.gate))).toMatchObject({ status: 403 });
    expect(await refusal(tap(gate, card.uid, B.movie))).toMatchObject({ status: 403 });
    const scanner = await staffCtx(["scan"], [B.gate]);
    expect((await tap(scanner, card.uid, B.gate)).taken!.qty).toBe(1);
    expect(await refusal(tap(await staffCtx(["scan"], [B.desk]), card.uid, B.gate))).toMatchObject({ status: 403 });
    await blockCard(desk, card.uid, { blocked: true }, DAY1);
    expect(await refusal(tap(gate, card.uid, B.gate))).toMatchObject({ code: "card_blocked" });
    expect(await purses(card.id)).toEqual({ [itemPurse("entry", S1)]: 1 });
    await blockCard(desk, card.uid, { blocked: false }, DAY1);
  });

  it("does nothing at the gate when the guest is short and the gate doesn't sell (winter)", async () => {
    const card = await walletCard(phone(), 1000);
    expect(await refusal(tap(gate, card.uid, B.gate))).toMatchObject({ code: "no_credit", available: 0 });
    expect(await cash(card.id)).toBe(1000);
  });
});

describe("event stalls", () => {
  it("the go-kart track takes only go-karting credits; short and not selling: refused and no money moves", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 1], [T.movie[0], 1]));
    const card = (await linkCard(b.id, { topup: 1000 })).view.card;
    const req = { boothId: B.kart, idempotencyKey: key() };
    expect(await refusal(useCredit(stall, card.uid, req, DAY1))).toMatchObject({ status: 409, code: "no_credit", available: 0 });
    expect(await cash(card.id)).toBe(1000);
    expect(await repo.festival.balances.get(card.id, itemPurse("movie-night", S1))).toBe(1);
    expect(await repo.festival.ledger.byRequest(L, req.idempotencyKey)).toEqual([]);
    // The movie hall does take the movie credit.
    expect((await tap(stall, card.uid, B.movie)).taken).toEqual({ qty: 1, label: "Movie Hall", leftToday: 0 });
  });

  it("a booth switched to sell when short buys at the counter price set right now", async () => {
    const card = await walletCard(phone(), 1000);
    await repo.festival.booths.update(B.kart, { buyWhenShort: true });
    await repo.listings.updateTicketType(T.kart[0], { counterPrice: 220 });
    try {
      const req = { boothId: B.kart, idempotencyKey: key() };
      const r = await useCredit(stall, card.uid, req, DAY1);
      expect(r.bought).toEqual({ qty: 1, unitPrice: 220, amount: 220 });
      expect(r.cash).toBe(780);
      const rows = await repo.festival.ledger.byRequest(L, req.idempotencyKey);
      expect(rows.map((x) => [x.type, x.purse, x.amount])).toEqual([["charge", CASH_PURSE, -220], ["credit_load", itemPurse("go-karting", S1), 1], ["credit_use", itemPurse("go-karting", S1), -1]]);
      expect(rows[1].refId).toBe(rows[0].id);
      expect(rows.every((x) => x.boothId === B.kart)).toBe(true);
    } finally {
      await repo.festival.booths.update(B.kart, { buyWhenShort: false });
      await repo.listings.updateTicketType(T.kart[0], { counterPrice: null });
    }
  });

  it("creditsPerTap is how many one tap takes when the operator doesn't say", async () => {
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 2], [T.movie[0], 2]));
    const card = (await linkCard(b.id)).view.card;
    await repo.festival.booths.update(B.movie, { creditsPerTap: 2 });
    try {
      expect((await tap(stall, card.uid, B.movie)).taken).toEqual({ qty: 2, label: "Movie Hall", leftToday: 0 });
    } finally {
      await repo.festival.booths.update(B.movie, { creditsPerTap: 1 });
    }
  });
});

describe("VIPs at the food stalls", () => {
  /** Charge with the total the screen shows; a member's card is told the discount and confirms with the new total. */
  async function pay(cardUid: string, boothId: string, items: [string, number][], listed: number) {
    const first = chargeCard(stall, cardUid, await chargeInput(boothId, items, listed), DAY1);
    try {
      return (await first).entry;
    } catch (e) {
      const err = e as { code?: string; extra?: { total: number } };
      if (err.code !== "discount_applies") throw e;
      return (await chargeCard(stall, cardUid, await chargeInput(boothId, items, err.extra!.total), DAY1)).entry;
    }
  }

  it("a member pays half at every food stall; a non-member pays full until tagged at the box office", async () => {
    const m = await makeUser({ name: "Member" });
    const mb = await buy(m, pick([T.membership, 1]));
    const member = (await linkCard(mb.id, { topup: 1000 })).view.card;
    expect(await pay(member.uid, B.food, [[FOOD.momos, 2]], 200)).toMatchObject({ amount: -100, discount: { name: "VIP: 50% off food & drinks", tag: "vip", amount: 100 } });
    expect(await pay(member.uid, B.chai, [[CHAI.chai, 2]], 40)).toMatchObject({ amount: -20, discount: { tag: "vip" } });

    const g = await makeUser({ name: "Guest" });
    const gb = await buy(g, pick([T.entry[0], 1]));
    const guest = (await linkCard(gb.id, { topup: 1000 })).view.card;
    expect(await pay(guest.uid, B.food, [[FOOD.momos, 2]], 200)).toMatchObject({ amount: -200, discount: null });
    const tagged = await setGuestTag(desk, gb.id, OpsGuestTagSchema.parse({ tag: "VIP", on: true }), DAY1);
    expect(tagged.memberTags).toEqual(["VIP"]);
    expect(await pay(guest.uid, B.food, [[FOOD.momos, 2]], 200)).toMatchObject({ amount: -100 });
    await setGuestTag(desk, gb.id, OpsGuestTagSchema.parse({ tag: "vip", on: false }), DAY1);
    expect(await pay(guest.uid, B.chai, [[CHAI.chai, 1]], 20)).toMatchObject({ amount: -20, discount: null });

    // Tagged on the card at the recharge counter instead.
    const walkIn = await walletCard(phone(), 500);
    await setCardTag(desk, walkIn.uid, { tag: "vip", on: true }, DAY1);
    expect(await pay(walkIn.uid, B.chai, [[CHAI.chai, 2]], 40)).toMatchObject({ amount: -20 });
  });

  it("setGuestTag refuses a tag the organiser doesn't use and a booking with no number", async () => {
    const g = await makeUser();
    const gb = await buy(g, pick([T.entry[0], 1]));
    expect(await refusal(setGuestTag(desk, gb.id, OpsGuestTagSchema.parse({ tag: "platinum", on: true }), DAY1))).toMatchObject({ status: 400 });
    const walkIn = await sellAtCounter(desk, legacySale({ boothId: B.desk, customer: { name: "No number", phone: "" }, lines: pick([T.entry[0], 1]), method: "cash", expectedTotal: 150, version: await version(), idempotencyKey: key() }), DAY1);
    expect(await refusal(setGuestTag(desk, walkIn.bookingId, OpsGuestTagSchema.parse({ tag: "vip", on: true }), DAY1))).toMatchObject({ status: 400, code: "phone_required" });
    expect(await refusal(setGuestTag(gate, gb.id, OpsGuestTagSchema.parse({ tag: "vip", on: true }), DAY1))).toMatchObject({ status: 403 });
  });
});

describe("what staff devices are told", () => {
  it("entry mode and the entry item keys; entry credits are marked on the card", async () => {
    const s = await opsState(gate, DAY1);
    expect(s).toMatchObject({ entryMode: "card", entryItemKeys: ["entry"] });
    expect(s.booths.find((b) => b.id === B.gate)).toMatchObject({ creditsPerTap: 1, buyWhenShort: false });
    expect((await opsState(owner, DAY1)).booths.find((b) => b.id === B.topup)).toMatchObject({ receiptMode: "manual" });
    const u = await makeUser();
    const b = await buy(u, pick([T.entry[0], 1], [T.movie[0], 1]));
    const card = (await linkCard(b.id)).view.card;
    expect((await getCard(desk, card.uid, DAY1)).credits.map((c) => [c.itemKey, c.entry])).toEqual([["entry", true], ["movie-night", false]]);
  });
});

describe("found while testing", () => {
  it("an entry ticket without an item key is still admission the gate takes", async () => {
    await repo.listings.updateTicketType(T.entry[3], { itemKey: null });
    try {
      const u = await makeUser();
      const b = await buy(u, pick([T.entry[3], 1]));
      const [e] = await ensureEntitlements(b.id);
      expect(e.itemKey).toBe("entry");
      const card = (await linkCard(b.id)).view.card;
      expect((await tap(gate, card.uid, B.gate, 1, new Date("2026-12-26T18:00:00+05:30"))).taken!.qty).toBe(1);
    } finally {
      await repo.listings.updateTicketType(T.entry[3], { itemKey: "entry" });
    }
  });

  it("a pass that carries only a tag gives it once, and takes it back on cancel", async () => {
    const club = { id: "t_wc_club", listingId: L, sessionId: null, name: "VIP Club", description: "", price: 500, qty: 50, sold: 0, perOrderMax: 2, isPass: true, kind: "pass" as const, itemKey: "vip-club", counterPrice: null, channel: "both" as const, includes: { entryAllDays: false, credits: [], tags: ["vip"] } };
    await rootDb().insertInto("ticketTypes").values(M.ticketToRow(club, 50)).execute();
    const u = await makeUser();
    const b = await buy(u, pick([club.id, 1]));
    expect(await repo.festival.entitlements.byBooking(b.id)).toEqual([]);
    expect(await tagsOf(u.phone)).toEqual(["vip"]);
    await repo.discounts.tags.remove(D.hostId, u.phone, "vip");
    await ensureEntitlements(b.id);
    await guestLookup(desk, b.id, DAY1);
    expect(await tagsOf(u.phone)).toEqual([]);

    const v = await makeUser();
    const c = await buy(v, pick([club.id, 1]));
    expect(await tagsOf(v.phone)).toEqual(["vip"]);
    await cancelBooking(v.id, c.id, BEFORE);
    expect(await tagsOf(v.phone)).toEqual([]);
    await rootDb().deleteFrom("ticketTypes").where("id", "=", club.id).execute();
  });
});
