import { beforeAll, describe, expect, it, vi } from "vitest";
import { BoothInputSchema, CASH_PURSE, DEFAULT_WALLET, FestivalSetupInputSchema, type EventListingInput, type FestivalSetup, type FestivalSetupInput, type User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { festivalSaleItems, passTierOnSale } from "@/lib/festival/cart";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow, makeListing } from "@/test/fixtures";
import { checkIn, getListingInput, listHostListings, resolveHostContext, saveListing, type HostContext } from "../host";
import { resolveOpsContext } from ".";
import { opsState } from "./state";
import { urlId } from "@/lib/url-id";
import {
  BoothPatchSchema,
  addBooth, addBoothItem, addStaff, getFestivalSetup, removeBooth, removeBoothItem, removeStaff, saveFestivalSetup, updateBooth, updateBoothItem, updateStaff,
} from "./setup";

// Two weeks before the event (23-26 Dec 2026).
const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const L: string = D.listingId;
const T = D.tickets;
const [S1, S2, , S4] = D.sessionIds;

let owner: HostContext;
beforeAll(async () => {
  await seedFestivalDemo(rootDb());
  owner = (await resolveHostContext((await repo.users.byId(D.ownerUserId)) as User))!;
});

const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number; code: string; message: string });
/** What the screen sends back: the setup without the read-only counts. */
const toInput = (s: FestivalSetup): FestivalSetupInput =>
  FestivalSetupInputSchema.parse({
    enabled: s.config.enabled,
    wallet: s.config.wallet,
    items: s.items.map((i) => ({ ...i, sold: undefined })),
    passes: s.passes.map((p) => ({ ...p, sold: undefined })),
  });
const festivalTickets = async (listingId = L) => (await repo.listings.ticketTypes([listingId])).filter((t) => t.kind !== "standard");
const events = (kind: string, listingId = L) => repo.festival.opsEvents.listByListing(listingId, { kind });
/** The clock is pinned, so "newest first" can't order rows written in one test: pick by what the row says. */
const event = async (kind: string, action?: string) => (await events(kind)).find((e) => !action || e.data?.action === action)!;
/** A confirmed booking holding `qty` of one ticket type. */
async function sell(ticketTypeId: string, sessionId: string | null, qty: number) {
  const u = await makeUser();
  return repo.bookings.insert(bookingRow({ userId: u.id, listingId: L, cityId: D.cityId, title: "Winter Carnival", items: [{ ticketTypeId, sessionId, resourceId: null, startsAt: "2026-12-24T16:00:00+05:30", endsAt: "2026-12-24T23:00:00+05:30", label: "x", qty, unitPrice: 100 }] }));
}
/** A manager on the demo organiser's team with the given scope. */
async function manager(scope: string[] | null): Promise<HostContext> {
  const u = await makeUser();
  await repo.members.insert({ id: newId("hm"), hostId: D.hostId, userId: u.id, phone: u.phone, name: "Manager", role: "manager", status: "active", invitedBy: D.ownerUserId, createdAt: NOW.toISOString(), scope });
  return (await resolveHostContext(u, D.hostId))!;
}

describe("getFestivalSetup", () => {
  it("groups tickets into items with one cell per day, entry first, passes in tier order", async () => {
    const s = await getFestivalSetup(owner, L);
    expect(s.listing).toMatchObject({ id: L, title: "Winter Carnival" });
    expect(s.config).toMatchObject({ enabled: true, wallet: { enabled: true, cardFee: 0 } });
    expect(s.sessions.map((x) => [x.id, x.label, x.day])).toEqual(D.sessionIds.map((id, i) => [id, `Day ${i + 1}`, `2026-12-${23 + i}`]));
    expect(s.items.map((i) => [i.itemKey, i.kind, i.channel, i.days.length])).toEqual([["entry", "entry", "both", 4], ["dj", "addon", "both", 4], ["movie-night", "addon", "both", 4], ["go-karting", "addon", "counter", 4]]);
    expect(s.items[0].days[0]).toEqual({ sessionId: S1, price: 100, counterPrice: 150, qty: 2000, perOrderMax: 10 });
    expect(s.items[1].days.map((d) => d.price)).toEqual([150, 150, 200, 300]);
    expect(s.passes.map((p) => p.id)).toEqual([T.passTier1, T.passTier2]);
    expect(s.booths).toHaveLength(7);
    expect(s.booths.find((b) => b.id === D.booths.food)!.items).toHaveLength(6);
    expect(s.staff.map((x) => x.id).sort()).toEqual([D.staff.booth.id, D.staff.desk.id, D.staff.gate.id]);
  });

  it("counts units sold per day from confirmed bookings", async () => {
    await sell(T.movie[3], S4, 3);
    const held = await sell(T.movie[3], S4, 5);
    await repo.bookings.update(held.id, { status: "cancelled" });
    const s = await getFestivalSetup(owner, L);
    expect(s.items.find((i) => i.itemKey === "movie-night")!.sold).toMatchObject({ [S1]: 0, [S4]: 3 });
  });
});

describe("saveFestivalSetup", () => {
  it("marks an item and a pass as featured, on every day of the item, and takes the mark off again", async () => {
    const before = await getFestivalSetup(owner, L);
    expect(before.passes.every((p) => !p.featured) && before.items.every((i) => !i.featured)).toBe(true);
    const input = toInput(before);
    input.passes[1].featured = true;
    input.items.find((i) => i.itemKey === "movie-night")!.featured = true;
    const after = await saveFestivalSetup(owner, L, input);
    expect(after.passes.map((p) => !!p.featured)).toEqual([false, true]);
    expect(after.items.filter((i) => i.featured).map((i) => i.itemKey)).toEqual(["movie-night"]);
    expect((await festivalTickets()).filter((t) => t.featured).map((t) => t.id).sort()).toEqual([...T.movie, T.passTier2].sort());
    expect(await repo.listings.ticketTypeById(T.entry[0])).not.toHaveProperty("featured");

    // A section name is kept per item (every day of it) and per pass, and blank clears it.
    const filed = toInput(after);
    filed.items.find((i) => i.itemKey === "go-karting")!.section = " Rides ";
    filed.passes[0].section = "Passes";
    const named = await saveFestivalSetup(owner, L, filed);
    expect(named.items.find((i) => i.itemKey === "go-karting")!.section).toBe("Rides");
    expect((await festivalTickets()).filter((t) => t.section).map((t) => [t.itemKey, t.section])).toEqual([...T.kart.map(() => ["go-karting", "Rides"]), ["season-pass", "Passes"]]);
    const cleared = toInput(named);
    cleared.passes[0].section = "";
    await saveFestivalSetup(owner, L, cleared);
    expect((await repo.listings.ticketTypeById(T.passTier1))!.section ?? null).toBeNull();

    const off = toInput(after);
    off.passes[1].featured = false;
    off.items.find((i) => i.itemKey === "movie-night")!.featured = false;
    await saveFestivalSetup(owner, L, off);
    expect((await festivalTickets()).some((t) => t.featured)).toBe(false);
  });

  it("a changed price updates the same ticket row, bumps the ops version and leaves an audit row", async () => {
    const before = await getFestivalSetup(owner, L);
    const ids = (await festivalTickets()).map((t) => t.id);
    const input = toInput(before);
    input.items[0].days[0] = { ...input.items[0].days[0], price: 120, counterPrice: 180 };
    const after = await saveFestivalSetup(owner, L, input);

    expect(after.listing.opsVersion).toBe(before.listing.opsVersion + 1);
    expect(await repo.listings.opsVersion(L)).toBe(before.listing.opsVersion + 1);
    expect(await repo.listings.ticketTypeById(T.entry[0])).toMatchObject({ price: 120, counterPrice: 180, kind: "entry", itemKey: "entry", sessionId: S1, qty: 2000 });
    expect(await repo.listings.ticketTypeById(T.entry[1])).toMatchObject({ price: 100, counterPrice: 150 });
    expect((await festivalTickets()).map((t) => t.id)).toEqual(ids);
    const ev = (await events("setup.prices")).find((e) => JSON.stringify(e.data).includes(T.entry[0]))!;
    expect(ev).toMatchObject({ operatorId: D.ownerUserId, data: { changed: [{ ticketTypeId: T.entry[0], label: "Entry · Day 1", before: { price: 100, counterPrice: 150 }, after: { price: 120, counterPrice: 180 } }], added: [], removed: [] } });
  });

  it("refuses to remove a cell that has sales; an unsold cell goes, and stock can be set to what is sold", async () => {
    await sell(T.dj[1], S2, 2);
    const base = toInput(await getFestivalSetup(owner, L));
    const dj = base.items.findIndex((i) => i.itemKey === "dj");

    const without = structuredClone(base);
    without.items[dj].days = without.items[dj].days.filter((d) => d.sessionId !== S2);
    const v = await repo.listings.opsVersion(L);
    const e = await err(saveFestivalSetup(owner, L, without));
    expect(e).toMatchObject({ status: 409, code: "has_sales" });
    expect(e!.message).toContain("DJ on Track · Day 2");
    expect(e!.message).toContain("set its quantity to 2");
    expect(await repo.listings.ticketTypeById(T.dj[1])).not.toBeNull();
    expect(await repo.listings.opsVersion(L)).toBe(v); // nothing changed, nothing to refresh

    // Removing the whole item (or a pass) with a sale is refused the same way.
    const noDj = structuredClone(base);
    noDj.items.splice(dj, 1);
    expect(await err(saveFestivalSetup(owner, L, noDj))).toMatchObject({ status: 409, code: "has_sales" });
    await sell(T.passTier1, null, 1);
    const noPass = structuredClone(base);
    noPass.passes.shift();
    expect(await err(saveFestivalSetup(owner, L, noPass))).toMatchObject({ status: 409, code: "has_sales" });

    // Stop selling it instead: quantity = sold is fine, below sold is not.
    const stopped = structuredClone(base);
    stopped.items[dj].days.find((d) => d.sessionId === S2)!.qty = 1;
    expect(await err(saveFestivalSetup(owner, L, stopped))).toMatchObject({ status: 409, code: "below_sold" });
    stopped.items[dj].days.find((d) => d.sessionId === S2)!.qty = 2;
    // An unsold cell can go: Go-Karting isn't offered on Day 4 any more.
    const kart = stopped.items.findIndex((i) => i.itemKey === "go-karting");
    stopped.items[kart].days = stopped.items[kart].days.filter((d) => d.sessionId !== S4);
    const after = await saveFestivalSetup(owner, L, stopped);
    expect(await repo.listings.ticketTypeById(T.dj[1])).toMatchObject({ qty: 2 });
    expect(await repo.listings.ticketTypeById(T.kart[3])).toBeNull();
    expect(after.items[kart].days.map((d) => d.sessionId)).toEqual(D.sessionIds.slice(0, 3));
    expect(after.items[dj].sold[S2]).toBe(2);
  });

  it("reordering the pass tiers keeps their ids (and their contents)", async () => {
    const before = await getFestivalSetup(owner, L);
    const input = toInput(before);
    input.passes.reverse();
    const after = await saveFestivalSetup(owner, L, input);
    expect(after.passes.map((p) => p.id)).toEqual([T.passTier2, T.passTier1]);
    expect((await festivalTickets()).filter((t) => t.kind === "pass").map((t) => t.id)).toEqual([T.passTier2, T.passTier1]);
    expect(await repo.listings.ticketTypeById(T.passTier1)).toMatchObject({ kind: "pass", isPass: true, itemKey: "season-pass", qty: 100, includes: { entryAllDays: true, credits: [{ itemKey: "movie-night", label: "Movie Night", qty: 1 }, { itemKey: "go-karting", label: "Go-Karting ride", qty: 1 }] } });
    expect((await events("setup.passes")).map((e) => e.data)).toContainEqual(expect.objectContaining({ orderBefore: [T.passTier1, T.passTier2], order: [T.passTier2, T.passTier1] }));

    // A new tier gets a new row after the others; the credit label is the add-on's name, not what was sent.
    const more = toInput(after);
    more.passes.push({ name: "Late pass", description: "", price: 700, counterPrice: null, qty: 9999, perOrderMax: 6, channel: "both", includes: { entryAllDays: true, credits: [{ itemKey: "dj", label: "whatever", qty: 2 }] } });
    const third = (await saveFestivalSetup(owner, L, more)).passes;
    expect(third.map((p) => p.id).slice(0, 2)).toEqual([T.passTier2, T.passTier1]);
    expect(third[2]).toMatchObject({ name: "Late pass", includes: { credits: [{ itemKey: "dj", label: "DJ on Track", qty: 2 }] } });
    expect(await repo.listings.ticketTypeById(third[2].id)).toMatchObject({ kind: "pass", isPass: true, itemKey: "season-pass", sessionId: null });
    // Put the demo order back for the tests below.
    const back = toInput(await getFestivalSetup(owner, L));
    back.passes = [back.passes[1], back.passes[0]];
    expect((await saveFestivalSetup(owner, L, back)).passes.map((p) => p.id)).toEqual([T.passTier1, T.passTier2]);
  });

  it("validates: add-ons need an entry ticket that day, unknown days and pass credits are rejected, wallet limits make sense", async () => {
    const base = toInput(await getFestivalSetup(owner, L));
    const noEntryDay = structuredClone(base);
    noEntryDay.items[0].days = noEntryDay.items[0].days.filter((d) => d.sessionId !== S1);
    const e = await err(saveFestivalSetup(owner, L, noEntryDay));
    expect(e).toMatchObject({ status: 400 });
    expect(e!.message).toContain("Day 1");

    const badDay = structuredClone(base);
    badDay.items[1].days[0].sessionId = "s_nope";
    expect(await err(saveFestivalSetup(owner, L, badDay))).toMatchObject({ status: 400 });
    const badCredit = structuredClone(base);
    badCredit.passes[0].includes.credits = [{ itemKey: "bungee", label: "Bungee", qty: 1 }];
    expect(await err(saveFestivalSetup(owner, L, badCredit))).toMatchObject({ status: 400 });
    const foreignPass = structuredClone(base);
    foreignPass.passes[0].id = T.entry[0];
    expect(await err(saveFestivalSetup(owner, L, foreignPass))).toMatchObject({ status: 400 });
    expect(await err(saveFestivalSetup(owner, L, { ...base, wallet: { ...base.wallet, minTopup: 500, maxTopup: 100 } }))).toMatchObject({ status: 400 });

    // Wallet and on/off changes are saved and audited.
    const v = await repo.listings.opsVersion(L);
    const after = await saveFestivalSetup(owner, L, { ...base, wallet: { ...base.wallet, cardFee: 50, minTopup: 100 } });
    expect(after.config.wallet).toMatchObject({ cardFee: 50, minTopup: 100 });
    expect((await repo.listings.byId(L))!.festival).toMatchObject({ enabled: true, wallet: { cardFee: 50 } });
    expect(after.listing.opsVersion).toBe(v + 1);
    expect((await events("setup.wallet"))[0].data).toMatchObject({ before: { cardFee: 0 }, after: { cardFee: 50 } });
  });

  it("a manager without the listing in scope is forbidden; one with it can save", async () => {
    const outside = await manager(["l_something_else"]);
    expect(await err(getFestivalSetup(outside, L))).toMatchObject({ status: 403 });
    const input = toInput(await getFestivalSetup(owner, L));
    expect(await err(saveFestivalSetup(outside, L, input))).toMatchObject({ status: 403 });
    expect(await err(addBooth(outside, L, { name: "Sneaky", type: "gate", itemKey: null, allowCustomAmount: false, active: true }))).toMatchObject({ status: 403 });
    expect(await err(addStaff(outside, L, { phone: "9811100000", boothIds: null, permissions: ["scan"] }))).toMatchObject({ status: 403 });
    expect(await err(removeStaff(outside, L, D.staff.gate.id))).toMatchObject({ status: 403 });

    const inside = await manager([L]);
    expect((await getFestivalSetup(inside, L)).listing.id).toBe(L);
    await saveFestivalSetup(inside, L, input);

    // Someone else's host: the listing doesn't exist for them.
    const other = (await resolveHostContext((await repo.users.byId("u_venue")) as User))!;
    expect(await err(getFestivalSetup(other, L))).toMatchObject({ status: 404 });
  });
});

describe("booths and menus", () => {
  it("adds, edits and removes a booth and its menu, bumping the version each time", async () => {
    let v = await repo.listings.opsVersion(L);
    const bumped = async () => expect(await repo.listings.opsVersion(L)).toBe(++v);

    let s = await addBooth(owner, L, { name: "Juice Bar", type: "fnb", itemKey: "ignored", allowCustomAmount: true, active: true });
    const booth = s.booths.find((b) => b.name === "Juice Bar")!;
    expect(booth).toMatchObject({ type: "fnb", itemKey: null, allowCustomAmount: true, active: true, items: [] });
    await bumped();

    s = await addBoothItem(owner, L, booth.id, { name: "Mosambi", price: 60 });
    const item = s.booths.find((b) => b.id === booth.id)!.items[0];
    expect(item).toMatchObject({ name: "Mosambi", price: 60, active: true });
    await bumped();
    s = await updateBoothItem(owner, L, booth.id, item.id, { price: 70 });
    expect(s.booths.find((b) => b.id === booth.id)!.items[0]).toMatchObject({ name: "Mosambi", price: 70, active: true });
    await bumped();
    expect(await event("setup.menu", "changed")).toMatchObject({ boothId: booth.id, operatorId: D.ownerUserId, data: { action: "changed", before: { price: 60 }, after: { price: 70 } } });
    // An item of another booth can't be reached through this one.
    expect(await err(updateBoothItem(owner, L, D.booths.food, item.id, { price: 1 }))).toMatchObject({ status: 404 });
    expect(await err(addBoothItem(owner, L, D.booths.gate, { name: "Tea", price: 10 }))).toMatchObject({ status: 400 });
    s = await removeBoothItem(owner, L, booth.id, item.id);
    expect(s.booths.find((b) => b.id === booth.id)!.items).toEqual([]);
    await bumped();

    // Activity booths must take one of the event's add-ons.
    expect(await err(addBooth(owner, L, { name: "Bungee", type: "activity", itemKey: "bungee", allowCustomAmount: false, active: true }))).toMatchObject({ status: 400 });
    expect(await err(updateBooth(owner, L, booth.id, { type: "activity" }))).toMatchObject({ status: 400 });
    s = await updateBooth(owner, L, booth.id, { name: "Juice & Shakes", active: false });
    expect(s.booths.find((b) => b.id === booth.id)).toMatchObject({ name: "Juice & Shakes", active: false, type: "fnb" });
    await bumped();

    // Never used: it can be deleted, and staff assigned to it lose just that booth.
    await addStaff(owner, L, { phone: "9822200001", name: "Juice person", boothIds: [booth.id, D.booths.chai], permissions: ["charge"] });
    await bumped();
    s = await removeBooth(owner, L, booth.id);
    expect(s.booths.some((b) => b.id === booth.id)).toBe(false);
    expect(s.staff.find((x) => x.phone === "9822200001")!.boothIds).toEqual([D.booths.chai]);
    await bumped();
  });

  it("GST is set per food stall, defaults to none, and is logged when it changes", async () => {
    let s = await addBooth(owner, L, { name: "GST Stall", type: "fnb", itemKey: null, allowCustomAmount: false, active: true });
    const booth = s.booths.find((b) => b.name === "GST Stall")!;
    expect(booth).toMatchObject({ gstRate: 0, gstInclusive: true });
    const v = await repo.listings.opsVersion(L);
    s = await updateBooth(owner, L, booth.id, { gstRate: 2.5, gstInclusive: false });
    expect(s.booths.find((b) => b.id === booth.id)).toMatchObject({ name: "GST Stall", gstRate: 2.5, gstInclusive: false });
    expect(await repo.listings.opsVersion(L)).toBe(v + 1);
    expect((await events("setup.booth")).find((e) => e.boothId === booth.id && e.data?.action === "changed")).toMatchObject({ data: { before: { gstRate: 0, gstInclusive: true }, after: { gstRate: 2.5, gstInclusive: false } } });
    // Renaming leaves it alone.
    s = await updateBooth(owner, L, booth.id, { name: "GST Stall 2" });
    expect(s.booths.find((b) => b.id === booth.id)).toMatchObject({ gstRate: 2.5, gstInclusive: false });
    // Only food stalls take money, so nothing else carries GST.
    s = await addBooth(owner, L, { name: "GST Gate", type: "gate", itemKey: null, allowCustomAmount: false, active: true, gstRate: 18, gstInclusive: false });
    expect(s.booths.find((b) => b.name === "GST Gate")).toMatchObject({ gstRate: 0, gstInclusive: true });
    expect(BoothInputSchema.safeParse({ name: "X", type: "fnb", itemKey: null, allowCustomAmount: false, active: true, gstRate: 41 }).success).toBe(false);
    expect(BoothPatchSchema.parse({ name: "Y" })).toEqual({ name: "Y" });
    await removeBooth(owner, L, booth.id);
    await removeBooth(owner, L, s.booths.find((b) => b.name === "GST Gate")!.id);
  });

  it("vendor details: saved on food stalls only, kept through other edits, checked, and hidden from staff devices", async () => {
    let s = await addBooth(owner, L, { name: "Vendor Stall", type: "fnb", itemKey: null, allowCustomAmount: false, active: true, vendor: { businessName: " Sharma Foods LLP ", gstin: "27aapfu0939f1zv", fssai: "10012022000123", contactName: "Asha", phone: "9876543210" } });
    const booth = s.booths.find((b) => b.name === "Vendor Stall")!;
    const vendor = { businessName: "Sharma Foods LLP", gstin: "27AAPFU0939F1ZV", fssai: "10012022000123", contactName: "Asha", phone: "9876543210" };
    expect(booth.vendor).toEqual(vendor);
    // The inline switches send one field: the vendor must survive them.
    s = await updateBooth(owner, L, booth.id, { active: false });
    s = await updateBooth(owner, L, booth.id, { active: true, gstRate: 5 });
    expect(s.booths.find((b) => b.id === booth.id)!.vendor).toEqual(vendor);
    // One field changed, the rest as sent.
    s = await updateBooth(owner, L, booth.id, { vendor: { ...vendor, phone: "" } });
    expect(s.booths.find((b) => b.id === booth.id)!.vendor).toEqual({ ...vendor, phone: null });
    expect((await events("setup.booth")).find((e) => e.boothId === booth.id && e.data?.action === "changed")).toMatchObject({ data: { after: { vendor: { gstin: "27AAPFU0939F1ZV" } } } });
    // Staff at the stall see the business, never the person.
    const staff = await opsState((await resolveOpsContext((await repo.users.byId(D.ownerUserId))!, L))!, NOW);
    expect(staff.booths.find((b) => b.id === booth.id)!.vendor).toEqual({ ...vendor, contactName: null, phone: null });
    // Typos are refused before anything is saved.
    expect(BoothPatchSchema.safeParse({ vendor: { gstin: "27AAPFU0939F1ZW" } }).success).toBe(false);
    expect(BoothPatchSchema.safeParse({ vendor: { fssai: "123" } }).success).toBe(false);
    expect(BoothPatchSchema.safeParse({ vendor: { phone: "12345" } }).success).toBe(false);
    expect(BoothPatchSchema.safeParse({ vendor: { businessName: "Only a name" } }).success).toBe(true);
    // Cleared with null or all blanks; never kept on a booth that isn't a food stall.
    s = await updateBooth(owner, L, booth.id, { vendor: { businessName: "  " } });
    expect(s.booths.find((b) => b.id === booth.id)!.vendor).toBeNull();
    s = await addBooth(owner, L, { name: "Vendor Gate", type: "gate", itemKey: null, allowCustomAmount: false, active: true, vendor });
    expect(s.booths.find((b) => b.name === "Vendor Gate")!.vendor).toBeNull();
    await removeBooth(owner, L, booth.id);
    await removeBooth(owner, L, s.booths.find((b) => b.name === "Vendor Gate")!.id);
  });

  it("a booth with history can't be deleted, only switched off", async () => {
    const card = await repo.festival.cards.insert({ id: newId("wc"), listingId: L, uid: "CARD0001", userId: null, bookingId: null, holderName: null, holderPhone: null, status: "active", issuedBy: D.ownerUserId, issuedBoothId: null, issuedAt: NOW.toISOString(), replacedById: null });
    await repo.festival.ledger.insert({
      id: newId("wl"), listingId: L, cardId: card.id, purse: CASH_PURSE, type: "charge", amount: -120, balanceAfter: 0, collected: 0, method: null, boothId: D.booths.food, operatorId: D.ownerUserId,
      note: null, items: [{ itemId: null, name: "Pav Bhaji", qty: 1, unitPrice: 120 }], refId: null, bookingId: null, day: "2026-12-23", requestId: "req_test_0001", createdAt: NOW.toISOString(), tax: null, discount: null, orderNo: null,
    });
    const e = await err(removeBooth(owner, L, D.booths.food));
    expect(e).toMatchObject({ status: 409, code: "has_history" });
    expect(e!.message).toContain("Switch it off instead");
    expect(await repo.festival.booths.byId(D.booths.food)).not.toBeNull();
    const s = await updateBooth(owner, L, D.booths.food, { active: false });
    expect(s.booths.find((b) => b.id === D.booths.food)).toMatchObject({ active: false });
    expect(s.booths.find((b) => b.id === D.booths.food)!.items).toHaveLength(6);
    // An activity booth whose add-on is no longer in the price list can still be switched off and renamed.
    await repo.festival.booths.update(D.booths.kart, { itemKey: "gone-item" });
    expect((await updateBooth(owner, L, D.booths.kart, { active: false, name: "Old track" })).booths.find((b) => b.id === D.booths.kart)).toMatchObject({ active: false, name: "Old track", itemKey: "gone-item" });
    expect(await err(updateBooth(owner, L, D.booths.kart, { itemKey: "gone-item" }))).toMatchObject({ status: 400 });
    await updateBooth(owner, L, D.booths.kart, { itemKey: "go-karting", active: true });
    // A booth of another event isn't found here.
    expect(await err(removeBooth(owner, "l_nope", D.booths.food))).toMatchObject({ status: 404 });
  });
});

describe("event staff", () => {
  it("removing sets the row aside; adding the same number again brings the same row back", async () => {
    const gate = D.staff.gate;
    const v = await repo.listings.opsVersion(L);
    let s = await removeStaff(owner, L, gate.id);
    expect(s.staff.some((x) => x.id === gate.id)).toBe(false);
    expect(await repo.festival.staff.byId(gate.id)).toMatchObject({ status: "removed", phone: gate.phone });

    s = await addStaff(owner, L, { phone: gate.phone, name: "Gate lead", boothIds: null, permissions: ["lookup", "scan", "stats"] });
    const back = s.staff.filter((x) => x.phone === gate.phone);
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ id: gate.id, status: "active", name: "Gate lead", boothIds: null, permissions: ["scan", "lookup", "stats"] });
    expect(await repo.listings.opsVersion(L)).toBe(v + 2);
    expect((await event("setup.staff", "added_back")).data).toMatchObject({ action: "added_back", staffId: gate.id });

    // Adding a number that is already on the list updates it rather than making a second row.
    s = await addStaff(owner, L, { phone: gate.phone, boothIds: [D.booths.gate], permissions: ["scan"] });
    expect(s.staff.filter((x) => x.phone === gate.phone)).toMatchObject([{ id: gate.id, name: "Gate lead", boothIds: [D.booths.gate], permissions: ["scan"] }]);
  });

  it("updates permissions and booths, and checks the booths belong to the event", async () => {
    const desk = D.staff.desk;
    const s = await updateStaff(owner, L, desk.id, { permissions: ["topup"], boothIds: [D.booths.topup] });
    expect(s.staff.find((x) => x.id === desk.id)).toMatchObject({ permissions: ["topup"], boothIds: [D.booths.topup], phone: desk.phone });
    expect(await err(updateStaff(owner, L, desk.id, { boothIds: ["bt_elsewhere"] }))).toMatchObject({ status: 400 });
    expect(await err(addStaff(owner, L, { phone: "9833300001", boothIds: ["bt_elsewhere"], permissions: [] }))).toMatchObject({ status: 400 });
    expect(await err(updateStaff(owner, "l_nope", desk.id, { permissions: [] }))).toMatchObject({ status: 404 });
  });
});

describe("the rest of the host console", () => {
  it("the old check-in scanner refuses a festival booking and leaves it untouched", async () => {
    const b = await sell(T.entry[0], S1, 2);
    const r = await checkIn(owner, `LOCAL:${b.code}`, new Date("2026-12-23T17:00:00+05:30"));
    expect(r).toMatchObject({ result: "invalid", message: "This event uses the staff portal. Open Event tools → Staff portal to scan." });
    expect(await repo.bookings.byId(b.id)).toMatchObject({ status: "confirmed", checkedInAt: null });
  });

  it("the listings table offers Event tools for ticketed events", async () => {
    const rows = await listHostListings(owner, NOW);
    expect(rows.find((r) => r.id === L)!.eventTools).toEqual({ href: `/host/listings/${urlId(L)}/festival`, on: true });
  });

  it("converting a listing, then saving it in the wizard, keeps every festival ticket and bumps the version", async () => {
    // A plain two-day draft of the same organiser, with one ordinary ticket.
    const { listing, sessions, tickets } = await makeListing({ listing: { templateId: "tpl_ticket_multi", status: "draft", media: [] }, sessionDays: [20, 21], tickets: [{ name: "Day ticket", price: 300 }] });
    const id = listing.id;
    const empty = await getFestivalSetup(owner, id);
    expect(empty).toMatchObject({ config: { enabled: false }, items: [], passes: [], booths: [], staff: [] });
    expect((await listHostListings(owner, NOW)).find((r) => r.id === id)!.eventTools).toEqual({ href: `/host/listings/${urlId(id)}/festival`, on: false });

    const cell = (sessionId: string, price: number) => ({ sessionId, price, counterPrice: null, qty: 500, perOrderMax: 10 });
    const setup = await saveFestivalSetup(owner, id, FestivalSetupInputSchema.parse({
      enabled: true,
      wallet: empty.config.wallet,
      items: [
        { itemKey: "silent-disco", name: "Silent Disco", kind: "addon", channel: "both", days: [cell(sessions[1].id, 150)] },
        { itemKey: "entry", name: "Entry", kind: "entry", channel: "both", days: sessions.map((s) => cell(s.id, 200)) },
      ],
      passes: [
        { name: "Early pass", price: 350, counterPrice: null, qty: 50, perOrderMax: 4, channel: "online", includes: { entryAllDays: true, credits: [{ itemKey: "silent-disco", label: "", qty: 1 }] } },
        { name: "Pass", price: 380, counterPrice: 400, qty: 9999, perOrderMax: 4, channel: "both", includes: { entryAllDays: true, credits: [] } },
      ],
    }));
    expect(setup.config.enabled).toBe(true);
    expect(setup.items.map((i) => i.itemKey)).toEqual(["entry", "silent-disco"]);
    // The ordinary ticket is left exactly as it was (the festival cart just doesn't sell it).
    expect(await repo.listings.ticketTypeById(tickets[0].id)).toMatchObject({ kind: "standard", name: "Day ticket", price: 300 });
    const stored = await festivalTickets(id);
    expect(stored.map((t) => [t.kind, t.name, t.sessionId])).toEqual([
      ["entry", "Entry", sessions[0].id], ["entry", "Entry", sessions[1].id], ["addon", "Silent Disco", sessions[1].id], ["pass", "Early pass", null], ["pass", "Pass", null],
    ]);
    expect((await events("setup.enabled", id))).toHaveLength(1);

    // The wizard loads every ticket. The host edits a note; meanwhile the tab's copy of the festival
    // rows is stale (a changed price) and incomplete (a row missing).
    const v = await repo.listings.opsVersion(id);
    const input = (await getListingInput(owner, id)).input as EventListingInput;
    expect(input.tickets).toHaveLength(6);
    const edited: EventListingInput = {
      ...input,
      thingsToKnow: ["Gates open at 4"],
      tickets: input.tickets.filter((t) => t.id !== stored[4].id).map((t) => (t.id === stored[0].id ? { ...t, price: 1, qty: 3, name: "Hacked", isPass: true } : t.id === tickets[0].id ? { ...t, price: 320 } : t)),
    };
    await saveListing(owner, edited, false, id);

    expect(await festivalTickets(id)).toEqual(stored);
    expect(await repo.listings.ticketTypeById(tickets[0].id)).toMatchObject({ kind: "standard", price: 320 });
    const saved = (await repo.listings.byId(id))!;
    expect(saved.thingsToKnow).toEqual(["Gates open at 4"]);
    expect(saved.festival).toMatchObject({ enabled: true, wallet: { leftover: "forfeit" } });
    expect(await repo.listings.opsVersion(id)).toBe(v + 1);
    expect((await getFestivalSetup(owner, id)).passes.map((p) => p.name)).toEqual(["Early pass", "Pass"]);

    // Removing a day in the wizard takes that day's cells with it; everything else stays.
    await saveListing(owner, { ...edited, sessions: [...input.sessions.slice(0, 1), { date: "2027-01-05", startMins: 960, endMins: 1380, capacity: 100, label: "" }], tickets: edited.tickets.filter((t) => t.sessionIndex !== 1) }, false, id);
    expect((await festivalTickets(id)).map((t) => t.id)).toEqual([stored[0].id, stored[3].id, stored[4].id]);
    expect(await repo.listings.opsVersion(id)).toBe(v + 2);
  });

  it("a listing that never had Event tools saves through the wizard exactly as before", async () => {
    const { listing, tickets } = await makeListing({ listing: { templateId: "tpl_ticket_multi", status: "draft", media: [] }, sessionDays: [20, 21], tickets: [{ name: "A" }, { name: "B" }] });
    const input = (await getListingInput(owner, listing.id)).input as EventListingInput;
    await saveListing(owner, { ...input, tickets: [input.tickets[1], input.tickets[0]] }, false, listing.id);
    expect((await repo.listings.ticketTypes([listing.id])).map((t) => t.id)).toEqual([tickets[1].id, tickets[0].id]);
    expect((await repo.listings.byId(listing.id))!.festival ?? null).toBeNull();
    expect(await repo.listings.opsVersion(listing.id)).toBe(0);
  });
});

describe("entry, the balance page, pass products and tap settings", () => {
  /** A fresh two-day event of the demo organiser with entry both days and one add-on, so the demo listing stays as it is. */
  async function freshEvent() {
    const { listing, sessions } = await makeListing({ listing: { templateId: "tpl_ticket_multi", status: "draft", media: [] }, sessionDays: [20, 21], tickets: [] });
    const cell = (sessionId: string, price: number) => ({ sessionId, price, counterPrice: null, qty: 500, perOrderMax: 10 });
    const base = FestivalSetupInputSchema.parse({
      enabled: true,
      wallet: { ...DEFAULT_WALLET, enabled: true },
      items: [
        { itemKey: "entry", name: "Entry", kind: "entry", channel: "both", days: sessions.map((s) => cell(s.id, 200)) },
        { itemKey: "dj", name: "DJ", kind: "addon", channel: "both", days: [cell(sessions[0].id, 100)] },
      ],
      passes: [],
    });
    return { id: listing.id, sessions, base };
  }
  const pass = (name: string, extra: Record<string, unknown> = {}) => ({ name, description: "", price: 500, counterPrice: null, qty: 9999, perOrderMax: 4, channel: "both" as const, includes: { entryAllDays: true, credits: [] }, ...extra });

  it("when the day ends is saved, 6 AM until set, kept when left out, and audited", async () => {
    const { id, base } = await freshEvent();
    expect((await saveFestivalSetup(owner, id, base)).config.dayEndsMins).toBe(360);
    expect((await saveFestivalSetup(owner, id, { ...base, dayEndsMins: 0 })).config.dayEndsMins).toBe(0);
    expect((await repo.listings.byId(id))!.festival).toMatchObject({ dayEndsMins: 0 });
    expect((await saveFestivalSetup(owner, id, base)).config.dayEndsMins).toBe(0);
    const logged = await events("setup.day_ends", id);
    expect(logged).toHaveLength(1);
    expect(logged[0].data).toEqual({ before: { dayEndsMins: 360 }, after: { dayEndsMins: 0 } });
    expect(FestivalSetupInputSchema.safeParse({ ...base, dayEndsMins: 601 }).success).toBe(false);
  });

  it("how people get in and the balance page are saved, kept when left out, and audited", async () => {
    const { id, base } = await freshEvent();
    let s = await saveFestivalSetup(owner, id, base);
    // Rows saved before these settings existed read as QR entry and no balance page.
    expect(s.config).toMatchObject({ entryMode: "qr", walletPage: { enabled: false, otp: true } });

    s = await saveFestivalSetup(owner, id, { ...base, entryMode: "card", walletPage: { enabled: true, otp: false } });
    expect(s.config).toMatchObject({ entryMode: "card", walletPage: { enabled: true, otp: false } });
    expect((await repo.listings.byId(id))!.festival).toMatchObject({ entryMode: "card", walletPage: { enabled: true, otp: false } });
    expect((await events("setup.entry", id))[0]).toMatchObject({ operatorId: D.ownerUserId, data: { before: { entryMode: "qr" }, after: { entryMode: "card" } } });
    expect((await events("setup.wallet_page", id))[0].data).toEqual({ before: { enabled: false, otp: true }, after: { enabled: true, otp: false } });

    // An older screen that doesn't send them keeps what is stored, and logs nothing for them.
    s = await saveFestivalSetup(owner, id, base);
    expect(s.config).toMatchObject({ entryMode: "card", walletPage: { enabled: true, otp: false } });
    expect(await events("setup.entry", id)).toHaveLength(1);
    expect(await events("setup.wallet_page", id)).toHaveLength(1);
  });

  it("entry on the card is refused while tap cards are off, whether it is sent or already stored", async () => {
    const { id, base } = await freshEvent();
    const off = { ...base.wallet, enabled: false };
    for (const entryMode of ["card", "both"] as const) {
      const e = await err(saveFestivalSetup(owner, id, { ...base, wallet: off, entryMode }));
      expect(e).toMatchObject({ status: 400, code: "wallet_off" });
      expect(e!.message).toContain("tap cards");
    }
    expect((await repo.listings.byId(id))!.festival ?? null).toBeNull(); // nothing saved
    expect((await saveFestivalSetup(owner, id, { ...base, wallet: off, entryMode: "qr" })).config).toMatchObject({ entryMode: "qr", wallet: { enabled: false } });

    // Stored as card entry, then a save that switches cards off without naming the entry mode.
    await saveFestivalSetup(owner, id, { ...base, entryMode: "both" });
    expect(await err(saveFestivalSetup(owner, id, { ...base, wallet: off }))).toMatchObject({ status: 400, code: "wallet_off" });
    expect((await repo.listings.byId(id))!.festival).toMatchObject({ entryMode: "both", wallet: { enabled: true } });
  });

  it("booth settings are kept only where they apply: receipts at counters, tap settings at gates and event stalls", async () => {
    const add = async (input: Parameters<typeof addBooth>[2]) => (await addBooth(owner, L, input)).booths.find((b) => b.name === input.name)!;
    const all = { receiptMode: "auto", creditsPerTap: 5, buyWhenShort: true } as const;
    const topup = await add({ name: "T Recharge", type: "topup", itemKey: null, allowCustomAmount: false, active: true, ...all });
    expect(topup).toMatchObject({ receiptMode: "auto", creditsPerTap: 1, buyWhenShort: false });
    const desk = await add({ name: "T Box office", type: "desk", itemKey: null, allowCustomAmount: false, active: true, receiptMode: "manual" });
    expect(desk).toMatchObject({ receiptMode: "manual", creditsPerTap: 1, buyWhenShort: false });
    const gate = await add({ name: "T Gate", type: "gate", itemKey: "movie-night", allowCustomAmount: false, active: true, receiptMode: "auto", creditsPerTap: 3 });
    // A gate takes the day's entry: it names no item, and refuses a short card unless told to sell.
    expect(gate).toMatchObject({ itemKey: null, receiptMode: "off", creditsPerTap: 3, buyWhenShort: false });
    const stall = await add({ name: "T Stall", type: "activity", itemKey: "movie-night", allowCustomAmount: false, active: true, receiptMode: "auto", creditsPerTap: 2 });
    expect(stall).toMatchObject({ itemKey: "movie-night", receiptMode: "off", creditsPerTap: 2, buyWhenShort: true });
    const food = await add({ name: "T Food", type: "fnb", itemKey: null, allowCustomAmount: false, active: true, ...all });
    expect(food).toMatchObject({ receiptMode: "off", creditsPerTap: 1, buyWhenShort: false });

    // Kept through other edits; logged when changed; dropped when the type no longer has them.
    let s = await updateBooth(owner, L, gate.id, { name: "T Gate 2" });
    expect(s.booths.find((b) => b.id === gate.id)).toMatchObject({ creditsPerTap: 3, buyWhenShort: false });
    s = await updateBooth(owner, L, gate.id, { buyWhenShort: true });
    expect((await events("setup.booth")).find((e) => e.boothId === gate.id && e.data?.action === "changed" && (e.data.after as { buyWhenShort: boolean }).buyWhenShort)).toMatchObject({ data: { before: { buyWhenShort: false, creditsPerTap: 3 }, after: { buyWhenShort: true } } });
    s = await updateBooth(owner, L, gate.id, { type: "desk", receiptMode: "auto" });
    expect(s.booths.find((b) => b.id === gate.id)).toMatchObject({ type: "desk", receiptMode: "auto", creditsPerTap: 1, buyWhenShort: false });
    expect(BoothInputSchema.safeParse({ name: "X", type: "gate", itemKey: null, allowCustomAmount: false, active: true, creditsPerTap: 21 }).success).toBe(false);
    for (const b of [topup, desk, gate, stall, food]) await removeBooth(owner, L, b.id);
  });

  it("a pass in its own group is a separate product, sold side by side; tiers of one group still sell in order", async () => {
    const { id, sessions, base } = await freshEvent();
    // Sent interleaved: the setup comes back by product, tiers in the order sent.
    const input = FestivalSetupInputSchema.parse({
      ...base,
      passes: [
        pass("Season Pass (early)", { group: "season-pass", qty: 10 }),
        pass("Event Membership", { group: "event-membership", price: 10_000, includes: { entryAllDays: true, credits: [{ itemKey: "dj", label: "", qty: 1 }], tags: [" VIP ", "Prime  Member", "vip"] } }),
        pass("Season Pass", { group: "season-pass" }),
      ],
    });
    const s = await saveFestivalSetup(owner, id, input);
    expect(s.passes.map((p) => [p.name, p.group])).toEqual([["Season Pass (early)", "season-pass"], ["Season Pass", "season-pass"], ["Event Membership", "event-membership"]]);
    const membership = s.passes[2];
    // Tags are stored as keys, once each.
    expect(membership.includes.tags).toEqual(["vip", "prime member"]);
    expect(await repo.listings.ticketTypeById(membership.id)).toMatchObject({ kind: "pass", itemKey: "event-membership", includes: { tags: ["vip", "prime member"], credits: [{ itemKey: "dj", label: "DJ", qty: 1 }] } });
    expect((await events("setup.passes", id))[0].data).toMatchObject({ added: expect.arrayContaining([expect.objectContaining({ label: "Event Membership", after: expect.objectContaining({ group: "event-membership" }) })]) });

    // On sale at once: the first season tier and the membership. The second season tier waits.
    const tickets = await repo.listings.ticketTypes([id]);
    const [early, regular] = s.passes;
    expect(passTierOnSale(tickets, "online")).toEqual(new Map([["season-pass", early.id], ["event-membership", membership.id]]));
    const sale = festivalSaleItems(tickets, sessions, { channel: "online", now: NOW }).filter((x) => x.ticket.kind === "pass");
    expect(sale.map((x) => [x.ticket.id, x.available, x.reason])).toEqual([[early.id, true, null], [regular.id, false, "pass_tier_unavailable"], [membership.id, true, null]]);

    // Saving what came back changes nothing and logs no pass change.
    const logged = (await events("setup.passes", id)).length;
    await saveFestivalSetup(owner, id, toInput(s));
    expect(await events("setup.passes", id)).toHaveLength(logged);

    // Reordering tiers inside a group is logged; a saved pass's group can't change.
    const swapped = toInput(s);
    swapped.passes = [{ ...swapped.passes[1], group: "event-membership" }, swapped.passes[0], swapped.passes[2]];
    const after = await saveFestivalSetup(owner, id, swapped);
    expect(after.passes.map((p) => [p.id, p.group])).toEqual([[regular.id, "season-pass"], [early.id, "season-pass"], [membership.id, "event-membership"]]);
    expect((await events("setup.passes", id)).map((e) => e.data)).toContainEqual(expect.objectContaining({ orderBefore: [early.id, regular.id, membership.id], order: [regular.id, early.id, membership.id] }));
    expect(passTierOnSale(await repo.listings.ticketTypes([id]), "online").get("season-pass")).toBe(regular.id);

    // A new group can't reuse an entry or add-on's id.
    const clash = toInput(after);
    clash.passes.push(pass("DJ pass", { group: "dj" }) as (typeof clash.passes)[number]);
    expect(await err(saveFestivalSetup(owner, id, clash))).toMatchObject({ status: 400 });
  });
});
