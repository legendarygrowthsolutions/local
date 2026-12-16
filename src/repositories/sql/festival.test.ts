import { describe, expect, it } from "vitest";
import { CASH_PURSE, itemPurse, type Entitlement, type LedgerEntry, type WalletCard } from "@/contracts";
import { rootDb } from "@/db/client";
import * as M from "@/db/mappers";
import { applyWinterCarnivalSetup, FESTIVAL_DEMO, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { setupTestDb } from "@/test/db";

setupTestDb(new Date("2026-12-10T12:00:00+05:30"));
const L = FESTIVAL_DEMO.listingId;
const f = repo.festival;
const at = "2026-12-23T12:00:00.000Z";
const MOVIE = itemPurse("movie-night");

let n = 0;
async function card(patch: Partial<WalletCard> = {}) {
  await seedFestivalDemo(rootDb());
  return f.cards.insert({ id: newId("wc"), listingId: L, uid: `04 a1:b2 ${String(++n).padStart(4, "0")}`, userId: null, bookingId: null, holderName: null, holderPhone: null, status: "active", issuedBy: "u_host", issuedBoothId: null, issuedAt: at, replacedById: null, ...patch });
}
const entitlement = (patch: Partial<Entitlement> = {}): Entitlement => ({ id: newId("ent"), listingId: L, bookingId: "bk_none", userId: "u_demo", kind: "addon", itemKey: "movie-night", label: "Movie Night", sessionId: null, qty: 3, used: 0, source: "ticket", createdAt: at, ...patch });
const entry = (cardId: string, patch: Partial<LedgerEntry>): LedgerEntry => ({ id: newId("wl"), listingId: L, cardId, purse: CASH_PURSE, type: "topup", amount: 0, balanceAfter: 0, collected: 0, method: null, boothId: null, operatorId: "u_host", note: null, items: null, refId: null, bookingId: null, day: "2026-12-23", requestId: "req_test_0001", createdAt: at, tax: null, discount: null, orderNo: null, ...patch });
const rawBalance = async (cardId: string, purse: string) => Number((await rootDb().selectFrom("walletBalances").select("balance").where("cardId", "=", cardId).where("purse", "=", purse).executeTakeFirst())?.balance);

describe("mappers: the unit rule", () => {
  it("cash is rupees <-> paise; item purses are whole credits, untouched", () => {
    expect(M.purseToDb(CASH_PURSE, 12.5)).toBe(1250);
    expect(M.purseFromDb(CASH_PURSE, 1250)).toBe(12.5);
    expect(M.purseToDb(MOVIE, 2)).toBe(2);
    expect(M.purseFromDb(itemPurse("dj", "s_1"), 2)).toBe(2);
  });

  it("a ledger row converts amount and balance only for cash; collected is always money", () => {
    const cash = M.ledgerToRow(entry("c1", { amount: -120.5, balanceAfter: 379.5, collected: 0, type: "charge", items: [{ itemId: "bi_1", name: "Pav Bhaji", qty: 1, unitPrice: 120.5 }] }));
    expect(cash).toMatchObject({ amount: -12050, balanceAfter: 37950, collected: 0 });
    expect(M.ledgerFromRow(cash)).toMatchObject({ amount: -120.5, balanceAfter: 379.5, items: [{ itemId: "bi_1", name: "Pav Bhaji", qty: 1, unitPrice: 120.5 }] });
    const credit = M.ledgerToRow(entry("c1", { purse: MOVIE, type: "credit_load", amount: 2, balanceAfter: 3 }));
    expect(credit).toMatchObject({ amount: 2, balanceAfter: 3 });
    expect(M.ledgerFromRow(credit)).toMatchObject({ purse: MOVIE, amount: 2, balanceAfter: 3 });
    const fee = M.ledgerToRow(entry("c1", { type: "card_fee", amount: 0, collected: 50, method: "cash" }));
    expect(fee.collected).toBe(5000);
    expect(M.ledgerFromRow(fee).collected).toBe(50);
    expect(M.balanceFromRow({ cardId: "c1", purse: CASH_PURSE, balance: 9900 }).balance).toBe(99);
    expect(M.balanceFromRow({ cardId: "c1", purse: MOVIE, balance: 2 }).balance).toBe(2);
  });

  it("tickets carry the festival fields; old shapes default to a standard ticket; a pass is always isPass", () => {
    const old = M.ticketToRow({ id: "t", listingId: "l", sessionId: null, name: "GA", description: "", price: 399, qty: 10, sold: 0, perOrderMax: 4, isPass: false }, 0);
    expect(old).toMatchObject({ kind: "standard", channel: "both", itemKey: null, counterPrice: null, includes: null, price: 39900 });
    expect(M.ticketFromRow(old)).toMatchObject({ kind: "standard", channel: "both", itemKey: null, counterPrice: null, includes: null, isPass: false });
    const includes = { entryAllDays: true, credits: [{ itemKey: "movie-night", label: "Movie Night", qty: 1 }] };
    const pass = M.ticketToRow({ ...M.ticketFromRow(old), kind: "pass", itemKey: "season-pass", counterPrice: 600, channel: "online", includes }, 1);
    expect(pass).toMatchObject({ isPass: 1, counterPrice: 60000, channel: "online" });
    expect(M.ticketFromRow(pass)).toMatchObject({ kind: "pass", isPass: true, counterPrice: 600, includes });
  });
});

describe("wallet balances", () => {
  it("credit creates the purse and adds; stored as paise for cash and units for items", async () => {
    const c = await card();
    expect(await f.balances.get(c.id, CASH_PURSE)).toBe(0);
    expect(await f.balances.credit(c.id, CASH_PURSE, 200.5)).toBe(200.5);
    expect(await f.balances.credit(c.id, CASH_PURSE, 99.5)).toBe(300);
    expect(await rawBalance(c.id, CASH_PURSE)).toBe(30000);
    expect(await f.balances.credit(c.id, MOVIE, 2)).toBe(2);
    expect(await rawBalance(c.id, MOVIE)).toBe(2);
    expect((await f.balances.listByCard(c.id)).map((b) => [b.purse, b.balance])).toEqual([[CASH_PURSE, 300], [MOVIE, 2]]);
    expect((await f.balances.listByListing(L)).filter((b) => b.cardId === c.id)).toHaveLength(2);
  });

  it("debit takes only what is there and never goes negative", async () => {
    const c = await card();
    expect(await f.balances.debit(c.id, CASH_PURSE, 10)).toBeNull(); // no purse yet
    await f.balances.credit(c.id, CASH_PURSE, 100);
    expect(await f.balances.debit(c.id, CASH_PURSE, 100.01)).toBeNull();
    expect(await f.balances.debit(c.id, CASH_PURSE, 60)).toBe(40);
    expect(await f.balances.debit(c.id, CASH_PURSE, 40)).toBe(0);
    expect(await f.balances.debit(c.id, CASH_PURSE, 0.01)).toBeNull();
    expect(await rawBalance(c.id, CASH_PURSE)).toBe(0);
  });

  it("many debits at once: exactly as many succeed as the balance covers", async () => {
    const c = await card();
    await f.balances.credit(c.id, CASH_PURSE, 100);
    const results = await Promise.all(Array.from({ length: 25 }, () => repo.transaction(() => f.balances.debit(c.id, CASH_PURSE, 10))));
    expect(results.filter((r) => r !== null)).toHaveLength(10);
    expect(Math.min(...results.filter((r): r is number => r !== null))).toBe(0);
    expect(await rawBalance(c.id, CASH_PURSE)).toBe(0);

    await f.balances.credit(c.id, MOVIE, 1);
    const uses = await Promise.all(Array.from({ length: 6 }, () => f.balances.debit(c.id, MOVIE, 1)));
    expect(uses.filter((r) => r !== null)).toEqual([0]);
    expect(await rawBalance(c.id, MOVIE)).toBe(0);
  });

  it("concurrent first credits to a new purse all count", async () => {
    const c = await card();
    await Promise.all(Array.from({ length: 8 }, () => f.balances.credit(c.id, CASH_PURSE, 25)));
    expect(await f.balances.get(c.id, CASH_PURSE)).toBe(200);
  });

  it("refuses zero, negative and fractional-credit amounts", async () => {
    const c = await card();
    await expect(f.balances.credit(c.id, CASH_PURSE, 0)).rejects.toThrow();
    await expect(f.balances.debit(c.id, CASH_PURSE, -5)).rejects.toThrow();
    await expect(f.balances.credit(c.id, MOVIE, 0.5)).rejects.toThrow();
  });
});

describe("entitlements", () => {
  it("consume never exceeds qty, also under concurrent attempts; release gives units back", async () => {
    const e = entitlement({ qty: 3 });
    expect(await f.entitlements.insertIfMissing(e)).toBe(true);
    expect(await f.entitlements.insertIfMissing({ ...e, qty: 99 })).toBe(false);
    expect((await f.entitlements.byId(e.id))!.qty).toBe(3);
    expect(await f.entitlements.consume(e.id, 4)).toBe(false);
    expect(await f.entitlements.consume(e.id, 2)).toBe(true);
    expect(await f.entitlements.consume(e.id, 2)).toBe(false);
    const got = await Promise.all(Array.from({ length: 5 }, () => f.entitlements.consume(e.id, 1)));
    expect(got.filter(Boolean)).toHaveLength(1);
    expect((await f.entitlements.byId(e.id))!.used).toBe(3);
    expect(await f.entitlements.release(e.id, 4)).toBe(false);
    expect(await f.entitlements.release(e.id, 1)).toBe(true);
    expect((await f.entitlements.byId(e.id))!.used).toBe(2);
    await expect(f.entitlements.consume(e.id, 0)).rejects.toThrow();
  });

  it("revoke deletes untouched rows and caps partly-used ones", async () => {
    const bookingId = newId("bk");
    const a = entitlement({ bookingId, qty: 2 });
    const b = entitlement({ bookingId, qty: 3, kind: "entry", itemKey: "entry", sessionId: "s_wc_d1" });
    await f.entitlements.insertIfMissing(a);
    await f.entitlements.insertIfMissing(b);
    await f.entitlements.consume(b.id, 1);
    expect(await f.entitlements.revoke(bookingId)).toEqual({ removed: 1, capped: 1 });
    expect(await f.entitlements.byBooking(bookingId)).toMatchObject([{ id: b.id, qty: 1, used: 1 }]);
    expect(await f.entitlements.byListing(L, { sessionId: "s_wc_d1", kind: "entry" })).toEqual(expect.arrayContaining([expect.objectContaining({ id: b.id })]));
  });
});

describe("ops requests and version", () => {
  it("a key can be claimed once; the stored result comes back", async () => {
    const key = newId("idem");
    const req = { listingId: L, key, kind: "topup", operatorId: "u_host", createdAt: at };
    expect(await f.opsRequests.get(L, key)).toBeNull();
    const claims = await Promise.all(Array.from({ length: 6 }, () => f.opsRequests.claim(req)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await f.opsRequests.claim(req)).toBe(false);
    await f.opsRequests.saveResult(L, key, { balance: 250.5, lines: [1, 2] });
    expect(await f.opsRequests.get(L, key)).toMatchObject({ kind: "topup", operatorId: "u_host", result: { balance: 250.5, lines: [1, 2] } });
    // The same key at another event is a different request.
    expect(await f.opsRequests.claim({ ...req, listingId: "l_other" })).toBe(true);
  });

  it("bumpOpsVersion counts up by one each time, also concurrently, and listing updates never reset it", async () => {
    await seedFestivalDemo(rootDb());
    const v0 = await repo.listings.opsVersion(L);
    expect(await repo.listings.bumpOpsVersion(L)).toBe(v0 + 1);
    await Promise.all(Array.from({ length: 5 }, () => repo.listings.bumpOpsVersion(L)));
    expect(await repo.listings.opsVersion(L)).toBe(v0 + 6);
    const stale = (await repo.listings.byId(L))!;
    await repo.listings.bumpOpsVersion(L);
    await repo.listings.update(L, { ...stale, title: "Winter Carnival" });
    expect((await repo.listings.byId(L))!.opsVersion).toBe(v0 + 7);
  });
});

describe("festival rows", () => {
  it("setFestival stores and clears the config; ordinary listings have none", async () => {
    await seedFestivalDemo(rootDb());
    expect((await repo.listings.byId(L))!.festival).toMatchObject({ enabled: true, wallet: { enabled: true, cardFee: 0 } });
    const plain = (await repo.listings.listAll()).find((l) => l.id !== L)!;
    expect(plain.festival).toBeUndefined();
    const on = await repo.listings.setFestival(plain.id, { enabled: true, wallet: { enabled: false, cardFee: 20, minTopup: 0, maxTopup: 500, maxBalance: 1000, leftover: "forfeit" } });
    expect(on!.festival!.wallet.cardFee).toBe(20);
    expect((await repo.listings.setFestival(plain.id, null))!.festival).toBeUndefined();
  });

  it("ticket types can be added, patched and removed one at a time", async () => {
    await seedFestivalDemo(rootDb());
    const before = await repo.listings.ticketTypes([L]);
    const t = await repo.listings.insertTicketType({ id: newId("t"), listingId: L, sessionId: "s_wc_d1", name: "Ferris Wheel", description: "", price: 80, qty: 50, sold: 0, perOrderMax: 4, isPass: false, kind: "addon", itemKey: "ferris", counterPrice: 100, channel: "counter", includes: null });
    const after = await repo.listings.ticketTypes([L]);
    expect(after.map((x) => x.id)).toEqual([...before.map((x) => x.id), t.id]); // appended after the last by sort
    const patched = await repo.listings.updateTicketType(t.id, { counterPrice: null, price: 90.5, channel: "both", sort: -1 });
    expect(patched).toMatchObject({ counterPrice: null, price: 90.5, channel: "both", kind: "addon", itemKey: "ferris", name: "Ferris Wheel" });
    expect((await repo.listings.ticketTypes([L]))[0].id).toBe(t.id);
    await repo.listings.removeTicketType(t.id);
    expect(await repo.listings.ticketTypeById(t.id)).toBeNull();
    expect((await repo.listings.ticketTypes([L])).map((x) => x.id)).toEqual(before.map((x) => x.id));
  });

  it("booths, menus and staff round-trip with money and JSON mapped", async () => {
    await seedFestivalDemo(rootDb());
    const booths = await f.booths.listByListing(L);
    expect(booths.map((b) => b.name)).toEqual(["Main Gate", "Box Office", "Recharge Counter", "Food Court 1", "Chai Stall", "Movie Hall", "Go-Kart Track"]);
    expect(await f.boothItems.listByBooth(FESTIVAL_DEMO.booths.chai)).toMatchObject([{ name: "Masala Chai", price: 20 }, { name: "Bun Maska", price: 40 }, { name: "Samosa", price: 25 }]);
    const item = await f.boothItems.insert({ id: newId("bi"), boothId: FESTIVAL_DEMO.booths.chai, listingId: L, name: "Filter Coffee", price: 30.5, active: true, sort: 9 });
    expect(await f.boothItems.update(item.id, { price: 35, active: false })).toMatchObject({ price: 35, active: false, name: "Filter Coffee" });
    expect((await f.boothItems.listByBooth(FESTIVAL_DEMO.booths.chai, { activeOnly: true })).map((i) => i.id)).not.toContain(item.id);
    await f.boothItems.remove(item.id);
    const booth = await f.booths.insert({ id: newId("bt"), listingId: L, name: "Temp", type: "fnb", itemKey: null, allowCustomAmount: true, active: false, sort: 20, gstRate: 0, gstInclusive: true, vendor: null, kotMode: "off", kotCopies: 1, receiptMode: "off", creditsPerTap: 1, buyWhenShort: false });
    expect((await f.booths.listByListing(L, { activeOnly: true })).map((b) => b.id)).not.toContain(booth.id);
    expect(await f.booths.update(booth.id, { active: true, name: "Juice Bar" })).toMatchObject({ active: true, name: "Juice Bar", allowCustomAmount: true });
    await f.booths.remove(booth.id);
    expect(await f.booths.byId(booth.id)).toBeNull();

    const staff = await f.staff.byListingPhone(L, FESTIVAL_DEMO.staff.gate.phone);
    expect(staff).toMatchObject({ permissions: ["scan", "lookup"], boothIds: [FESTIVAL_DEMO.booths.gate], userId: null, status: "active" });
    expect((await f.staff.byPhone(FESTIVAL_DEMO.staff.gate.phone)).map((s) => s.id)).toEqual([staff!.id]);
    expect(await f.staff.byListing(L)).toHaveLength(3);
  });

  it("a card uid is unique per event and looked up normalised; ledger rows keep their order", async () => {
    const c = await card({ uid: "04:aa-bb cc" });
    expect(c.uid).toBe("04AABBCC");
    expect((await f.cards.byUid(L, " 04aabbcc "))!.id).toBe(c.id);
    await expect(card({ uid: "04AABBCC" })).rejects.toThrow();
    expect(await f.cards.update(c.id, { status: "blocked", holderName: "Riya" })).toMatchObject({ status: "blocked", holderName: "Riya", uid: "04AABBCC" });

    const req = newId("req");
    const topup = await f.ledger.insert(entry(c.id, { type: "topup", amount: 500, balanceAfter: 500, collected: 500, method: "upi", requestId: req, boothId: FESTIVAL_DEMO.booths.topup }));
    const charge = await f.ledger.insert(entry(c.id, { type: "charge", amount: -140, balanceAfter: 360, requestId: req, boothId: FESTIVAL_DEMO.booths.food, items: [{ itemId: null, name: "Pav Bhaji", qty: 1, unitPrice: 120 }, { itemId: null, name: "Water Bottle", qty: 1, unitPrice: 20 }] }));
    const use = await f.ledger.insert(entry(c.id, { purse: MOVIE, type: "credit_use", amount: -1, balanceAfter: 0, requestId: newId("req"), boothId: FESTIVAL_DEMO.booths.movie, day: "2026-12-24" }));
    expect((await f.ledger.listByCard(c.id)).map((e) => e.id)).toEqual([use.id, charge.id, topup.id]);
    expect((await f.ledger.byRequest(L, req)).map((e) => e.id)).toEqual([topup.id, charge.id]);
    expect(await f.ledger.byId(charge.id)).toMatchObject({ amount: -140, balanceAfter: 360, items: [{ name: "Pav Bhaji", unitPrice: 120 }, { name: "Water Bottle", unitPrice: 20 }] });
    expect(await f.ledger.byId(use.id)).toMatchObject({ purse: MOVIE, amount: -1, balanceAfter: 0, collected: 0 });
    expect((await f.ledger.listByListing(L, { cardId: c.id, day: "2026-12-23" })).map((e) => e.id)).toEqual([charge.id, topup.id]);
    expect((await f.ledger.listByListing(L, { cardId: c.id, boothId: FESTIVAL_DEMO.booths.food })).map((e) => e.id)).toEqual([charge.id]);
    expect((await f.ledger.listByListing(L, { cardId: c.id, types: ["topup", "credit_use"], limit: 1 })).map((e) => e.id)).toEqual([use.id]);
    const refund = await f.ledger.insert(entry(c.id, { type: "refund", amount: 140, balanceAfter: 500, refId: charge.id, requestId: newId("req") }));
    expect((await f.ledger.byRef(charge.id)).map((e) => e.id)).toEqual([refund.id]);

    const r = await f.redemptions.insert({ id: newId("rd"), entitlementId: "ent_x", bookingId: "bk_x", listingId: L, kind: "admit", qty: 2, boothId: FESTIVAL_DEMO.booths.gate, operatorId: "u_host", cardId: null, day: "2026-12-23", requestId: req, createdAt: at });
    expect(await f.redemptions.listByListing(L, { day: "2026-12-23", kind: "admit", boothId: FESTIVAL_DEMO.booths.gate })).toEqual(expect.arrayContaining([expect.objectContaining({ id: r.id, qty: 2 })]));
    expect((await f.redemptions.byRequest(L, req)).map((x) => x.id)).toEqual([r.id]);
    const ev = await f.opsEvents.insert({ id: newId("oe"), listingId: L, kind: "card_blocked", boothId: null, operatorId: "u_host", cardId: c.id, bookingId: null, data: { note: "lost" }, createdAt: at });
    expect(await f.opsEvents.listByListing(L, { cardId: c.id })).toMatchObject([{ id: ev.id, data: { note: "lost" } }]);
  });

  it("the demo festival loads once: a second run adds nothing", async () => {
    await seedFestivalDemo(rootDb());
    const again = await seedFestivalDemo(rootDb());
    expect(Object.values(again).every((x) => x === 0)).toBe(true);
    expect(await repo.listings.ticketTypes([L])).toHaveLength(18);
  });

  it("booths keep the counter settings (0036); a row written without them gets the defaults", async () => {
    await seedFestivalDemo(rootDb());
    const booth = await f.booths.insert({ id: newId("bt"), listingId: L, name: "Bumper Cars", type: "activity", itemKey: "bumper", allowCustomAmount: false, active: true, sort: 30, gstRate: 0, gstInclusive: true, vendor: null, kotMode: "off", kotCopies: 1, receiptMode: "auto", creditsPerTap: 3, buyWhenShort: false });
    expect(await f.booths.byId(booth.id)).toMatchObject({ receiptMode: "auto", creditsPerTap: 3, buyWhenShort: false });
    expect(await f.booths.update(booth.id, { receiptMode: "manual", creditsPerTap: 2, buyWhenShort: true })).toMatchObject({ receiptMode: "manual", creditsPerTap: 2, buyWhenShort: true });
    expect(await f.booths.update(booth.id, { name: "Bumpers" })).toMatchObject({ name: "Bumpers", receiptMode: "manual", creditsPerTap: 2, buyWhenShort: true });
    await f.booths.remove(booth.id);

    // Inserted the way rows were before 0036 (no value for the new columns): the column defaults.
    const { receiptMode, creditsPerTap, buyWhenShort, ...old } = M.boothToRow({ ...booth, id: newId("bt"), receiptMode: "auto", creditsPerTap: 5, buyWhenShort: false });
    void receiptMode; void creditsPerTap; void buyWhenShort;
    await rootDb().insertInto("booths").values(old).execute();
    expect(await f.booths.byId(old.id)).toMatchObject({ receiptMode: "off", creditsPerTap: 1, buyWhenShort: true });
    await f.booths.remove(old.id);
  });

  it("member tags: removeGranted takes away only a tag given by that grant; a repeated add changes nothing", async () => {
    const tags = repo.discounts.tags;
    const host = FESTIVAL_DEMO.hostId;
    const t = (phone: string) => ({ hostId: host, phone, tag: "vip", name: null, createdAt: at });
    expect(await tags.add(t("9800000001"), "pass:bk_a")).toBe(true);
    expect(await tags.add(t("9800000001"), "pass:bk_b")).toBe(false);
    expect(await tags.add(t("9800000002"), "u_host")).toBe(true);
    expect(await tags.removeGranted(host, "9800000001", "vip", "pass:bk_b")).toBe(false);
    expect(await tags.removeGranted(host, "9800000002", "vip", "pass:bk_a")).toBe(false);
    expect((await tags.forPhone("9800000001", host)).host).toEqual(["vip"]);
    expect(await tags.removeGranted(host, "9800000001", "vip", "pass:bk_a")).toBe(true);
    expect((await tags.forPhone("9800000001", host)).host).toEqual([]);
    expect((await tags.forPhone("9800000002", host)).host).toEqual(["vip"]);
    // Two adds at once: one row, neither fails.
    expect((await Promise.all([tags.add(t("9800000003"), "a"), tags.add(t("9800000003"), "b")])).filter(Boolean)).toHaveLength(1);
  });

  // Last: it switches the shared demo festival over to the winter setup.
  it("switching a loaded carnival to the tap-card setup adds the membership and the VIP rule, once", async () => {
    await seedFestivalDemo(rootDb());
    const changed = await applyWinterCarnivalSetup(rootDb(), "card");
    expect(changed).toEqual(expect.arrayContaining(["Event Membership pass added", "VIP food rule added"]));
    expect(await applyWinterCarnivalSetup(rootDb(), "card")).toEqual([]);
    const listing = (await repo.listings.byId(L))!;
    expect(listing.festival).toMatchObject({ entryMode: "card", walletPage: { enabled: true, otp: true } });
    expect((await f.booths.byId(FESTIVAL_DEMO.booths.kart))!).toMatchObject({ buyWhenShort: false, creditsPerTap: 1 });
    expect((await f.booths.byId(FESTIVAL_DEMO.booths.topup))!).toMatchObject({ receiptMode: "manual", name: "Recharge Counter" });
    expect((await repo.listings.ticketTypes([L])).find((t) => t.id === FESTIVAL_DEMO.tickets.membership)).toMatchObject({ kind: "pass", itemKey: "event-membership", includes: { tags: ["vip"] } });
    expect((await repo.discounts.rules.byId(FESTIVAL_DEMO.vipFoodRuleId))).toMatchObject({ audience: "tag", tag: "vip", boothIds: null });
    // Loading the demo again afterwards adds nothing either.
    expect(Object.values(await seedFestivalDemo(rootDb(), { setup: "card" })).every((x) => x === 0)).toBe(true);
  });

  it("then to the winter setup: tap cards off, QR entry, a food billing counter and its operator; nothing removed", async () => {
    const changed = await applyWinterCarnivalSetup(rootDb());
    expect(changed).toEqual(expect.arrayContaining(["Food Billing Counter added", "listing description (no tap cards)"]));
    expect(await applyWinterCarnivalSetup(rootDb())).toEqual([]);
    const listing = (await repo.listings.byId(L))!;
    expect(listing.festival).toMatchObject({ enabled: true, entryMode: "qr", wallet: { enabled: false }, walletPage: { enabled: false } });
    expect(listing.description).toContain("Food Billing Counter");
    expect((await f.booths.byId(FESTIVAL_DEMO.booths.billing))!).toMatchObject({ type: "billing", kotMode: "manual", receiptMode: "manual", active: true });
    expect((await f.booths.byId(FESTIVAL_DEMO.booths.topup))!).toMatchObject({ active: true, name: "Recharge Counter" });
    expect((await f.staff.byListing(L)).find((s) => s.id === FESTIVAL_DEMO.staff.billing.id)).toMatchObject({ permissions: ["bill", "discount", "refund"], boothIds: [FESTIVAL_DEMO.booths.billing] });
    // Paintball: sold only at the venue, with its own stall, worked by the demo stall operator.
    expect(changed).toEqual(expect.arrayContaining(["Paintball (paid at the venue) added", "Paintball Arena added"]));
    const paint = (await repo.listings.ticketTypes([L])).filter((t) => t.itemKey === "paintball");
    expect(paint).toHaveLength(4);
    expect(paint.every((t) => t.channel === "counter" && t.kind === "addon" && t.sessionId)).toBe(true);
    expect((await f.booths.byId(FESTIVAL_DEMO.booths.paint))!).toMatchObject({ type: "activity", itemKey: "paintball", active: true });
    expect((await f.staff.byListing(L)).find((s) => s.id === FESTIVAL_DEMO.staff.booth.id)!.boothIds).toContain(FESTIVAL_DEMO.booths.paint);
    // Right after go-karting, as on a fresh load; the passes move down.
    expect(await order()).toEqual(expect.stringContaining("go-karting go-karting go-karting go-karting paintball paintball paintball paintball pass"));
  });

  it("a carnival loaded before Paintball existed, renumbered by the setup editor, gets it after go-karting", async () => {
    const db = rootDb();
    await db.deleteFrom("ticketTypes").where("id", "in", [...FESTIVAL_DEMO.tickets.paint]).execute();
    await db.updateTable("ticketTypes").set((eb) => ({ sort: eb("sort", "+", 1000) })).where("listingId", "=", L).execute();
    // What `npm run festival:winter` does first: load whatever is missing.
    expect((await seedFestivalDemo(db, { setup: "winter" })).ticketTypes).toBe(4);
    expect(await order()).toBe(
      "entry entry entry entry dj dj dj dj movie-night movie-night movie-night movie-night go-karting go-karting go-karting go-karting paintball paintball paintball paintball pass pass pass",
    );
    const sorts = (await db.selectFrom("ticketTypes").select("sort").where("listingId", "=", L).execute()).map((r) => r.sort);
    expect(new Set(sorts).size).toBe(sorts.length);
    expect(Math.min(...sorts)).toBe(1000);
    expect(await applyWinterCarnivalSetup(db)).toEqual([]);
  });
});

/** The demo festival's tickets in display order: item keys, passes as "pass". */
async function order() {
  const rows = await rootDb().selectFrom("ticketTypes").select(["itemKey", "isPass", "sort"]).where("listingId", "=", L).orderBy("sort").execute();
  return rows.map((r) => (r.isPass ? "pass" : r.itemKey)).join(" ");
}
