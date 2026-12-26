import { beforeAll, describe, expect, it, vi } from "vitest";
import { CASH_PURSE, OPS_PERMISSIONS, type Booking } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { festivalSaleItems, priceFestivalCart, type CartChannel, type HeldEntry } from "@/lib/festival/cart";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { bookingRow, makeListing } from "@/test/fixtures";
import { buildTicketLines } from "../booking-items";
import { loadInventory } from "../inventory";
import {
  assertOps, buildFestivalLines, bumpOpsVersion, ensureEntitlements, festivalOf, guestEntitlements, guestView, heldEntry, isFestival, isSharedWalkIn, opsBooth, opsEventsFor,
  resolveOpsContext, revokeEntitlements, sessionDay, todaySession, withOpsRequest, type OpsContext,
} from ".";

// Two weeks before the event (23-26 Dec 2026, 16:00-23:00 IST).
const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const L = D.listingId;
const T = D.tickets;
const [S1, S2, , S4] = D.sessionIds;
/** The clock is pinned, so bookings made "later" in a test say so explicitly (guests' bookings are read oldest first). */
const LATER = { createdAt: new Date(NOW.getTime() + 60_000).toISOString() };
const pick = (...p: [string, number][]) => p.map(([ticketTypeId, qty]) => ({ ticketTypeId, qty }));

beforeAll(async () => {
  await seedFestivalDemo(rootDb());
});

const listing = async () => (await repo.listings.byId(L))!;
const tpl = async () => (await repo.templates.byId("tpl_ticket_multi"))!;

type Outcome = { total: number; labels: string[] } | { error: string; status: number; message: string };

/**
 * Price a selection on the server and with the client cart helper on the same stock, assert they
 * agree (same total and lines, or the same first problem), and return the outcome.
 */
async function order(tickets: { ticketTypeId: string; qty: number }[], opts: { channel?: CartChannel; userId?: string; ignoreOrderLimits?: boolean; now?: Date } = {}): Promise<Outcome> {
  const now = opts.now ?? NOW;
  const channel = opts.channel ?? "online";
  const l = await listing();
  const t = await tpl();
  const inv = (await loadInventory([l], now)).get(L)!;
  const held: HeldEntry | undefined = opts.userId ? await heldEntry(L, opts.userId) : undefined;
  const cart = priceFestivalCart(inv.tickets, inv.sessions, tickets, { channel, now, maxPerType: t.rules.maxPerOrder, ignoreOrderLimits: opts.ignoreOrderLimits, held });
  try {
    const lines = await buildFestivalLines(l, t, { tickets }, now, { channel, userId: opts.userId, ignoreOrderLimits: opts.ignoreOrderLimits });
    expect(cart.ok).toBe(true);
    expect(cart.total).toBe(lines.subtotal);
    expect(cart.lines.map((x) => [x.ticketTypeId, x.sessionId, x.qty, x.unitPrice, x.startsAt, x.endsAt, x.label])).toEqual(lines.items.map((i) => [i.ticketTypeId, i.sessionId, i.qty, i.unitPrice, i.startsAt, i.endsAt, i.label]));
    expect([cart.startsAt, cart.endsAt]).toEqual([lines.startsAt, lines.endsAt]);
    expect(lines.session).toBeNull();
    return { total: lines.subtotal, labels: lines.items.map((i) => `${i.qty} × ${i.label}`) };
  } catch (e) {
    const err = e as { status?: number; code?: string; message: string };
    if (!err.status) throw e;
    expect(cart.ok).toBe(false);
    expect(cart.issues[0]).toMatchObject({ message: err.message, status: err.status });
    if (err.status === 409) expect(cart.issues[0].code).toBe(err.code);
    return { error: cart.issues[0].code, status: err.status, message: err.message };
  }
}

/** A confirmed booking for these picks, built through the server path. */
async function book(userId: string, tickets: { ticketTypeId: string; qty: number }[], patch: Partial<Booking> = {}, channel: CartChannel = "online") {
  const lines = await buildFestivalLines(await listing(), await tpl(), { tickets }, NOW, { channel, userId, ignoreOrderLimits: true });
  const total = lines.subtotal;
  return repo.bookings.insert(bookingRow({ userId, listingId: L, cityId: D.cityId, title: "Winter Carnival", items: lines.items, startsAt: lines.startsAt, endsAt: lines.endsAt, price: { subtotal: total, discount: 0, convenienceFee: 0, gstOnFee: 0, total }, attendee: { name: "Riya", phone: "9811111111", answers: {} }, ...patch }));
}

describe("config helpers", () => {
  it("festivalOf is null unless enabled, and fills wallet defaults", async () => {
    expect(festivalOf({})).toBeNull();
    expect(festivalOf({ festival: null })).toBeNull();
    expect(festivalOf({ festival: { enabled: false, wallet: { enabled: true, cardFee: 0, minTopup: 0, maxTopup: 1, maxBalance: 1, leftover: "forfeit" } } })).toBeNull();
    const f = festivalOf(await listing())!;
    expect(f).toMatchObject({ enabled: true, wallet: { enabled: true, cardFee: 0, leftover: "forfeit", maxTopup: 10_000 } });
    expect(festivalOf({ festival: { enabled: true, wallet: { enabled: true } } as never })!.wallet).toMatchObject({ cardFee: 0, maxBalance: 50_000 });
    expect(isFestival(await listing())).toBe(true);
    expect(isSharedWalkIn({ phone: "walkin-h_mumbai_1" })).toBe(true);
    expect(isSharedWalkIn({ phone: "9811111111" })).toBe(false);
  });

  it("sessionDay / todaySession follow IST and the running session", async () => {
    const sessions = await repo.listings.sessions([L]);
    expect(sessions.map(sessionDay)).toEqual(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
    expect(todaySession(sessions, NOW, 360)).toBeNull();
    expect(todaySession(sessions, new Date("2026-12-23T09:00:00+05:30"), 360)!.id).toBe(S1); // before gates open, same IST date
    expect(todaySession(sessions, new Date("2026-12-24T22:59:00+05:30"), 360)!.id).toBe(S2);
    expect(todaySession(sessions, new Date("2026-12-27T00:30:00+05:30"), 360)!.id).toBe(S4); // the last night, until 6 AM
    expect(todaySession(sessions, new Date("2026-12-27T06:00:00+05:30"), 360)).toBeNull();
    const late = [{ startsAt: "2026-12-23T16:00:00+05:30", endsAt: "2026-12-24T02:00:00+05:30" }, { startsAt: "2026-12-24T16:00:00+05:30", endsAt: "2026-12-25T02:00:00+05:30" }];
    expect(todaySession(late, new Date("2026-12-24T01:00:00+05:30"), 360)).toBe(late[0]); // still last night's session
  });

  it("bumpOpsVersion returns the next version", async () => {
    const v = await repo.listings.opsVersion(L);
    expect(await bumpOpsVersion(L)).toBe(v + 1);
  });
});

describe("buildFestivalLines (and the cart helper agrees)", () => {
  it("Day 1 entry + Movie Night = 350", async () => {
    expect(await order(pick([T.entry[0], 1], [T.movie[0], 1]))).toEqual({ total: 350, labels: ["1 × Entry · Day 1", "1 × Movie Night · Day 1"] });
  });

  it("Riya: entry for two days + DJ day 1 + Movie day 4 = 600; each line keeps its own day", async () => {
    const tickets = pick([T.entry[0], 1], [T.entry[3], 1], [T.dj[0], 1], [T.movie[3], 1]);
    expect(await order(tickets)).toMatchObject({ total: 600 });
    const lines = await buildFestivalLines(await listing(), await tpl(), { tickets }, NOW, { channel: "online" });
    expect(lines.items.map((i) => [i.label, i.sessionId, i.unitPrice, i.startsAt])).toEqual([
      ["Entry · Day 1", S1, 100, "2026-12-23T16:00:00+05:30"],
      ["Entry · Day 4", S4, 100, "2026-12-26T16:00:00+05:30"],
      ["DJ on Track · Day 1", S1, 150, "2026-12-23T16:00:00+05:30"],
      ["Movie Night · Day 4", S4, 250, "2026-12-26T16:00:00+05:30"],
    ]);
    expect([lines.startsAt, lines.endsAt]).toEqual(["2026-12-23T16:00:00+05:30", "2026-12-26T23:00:00+05:30"]);
  });

  it("DJ on Track is priced per day; repeated picks of a type merge into one line", async () => {
    expect(await order(pick([T.entry[2], 2], [T.dj[2], 1], [T.dj[2], 1], [T.entry[3], 1], [T.dj[3], 1]))).toEqual({
      total: 2 * 100 + 100 + 2 * 200 + 300,
      labels: ["2 × Entry · Day 3", "1 × Entry · Day 4", "2 × DJ on Track · Day 3", "1 × DJ on Track · Day 4"],
    });
  });

  it("an add-on without that day's entry is rejected", async () => {
    expect(await order(pick([T.movie[0], 1]))).toMatchObject({ error: "addon_needs_entry", status: 400 });
    // Entry for a different day doesn't count.
    expect(await order(pick([T.entry[1], 1], [T.movie[0], 1]))).toMatchObject({ error: "addon_needs_entry", status: 400 });
  });

  it("an add-on is allowed with a pass; pass lines span the whole event; passes and day entry mix", async () => {
    expect(await order(pick([T.passTier1, 1], [T.dj[1], 1]))).toEqual({ total: 650, labels: ["1 × DJ on Track · Day 2", "1 × Season Pass (first 100)"] });
    const lines = await buildFestivalLines(await listing(), await tpl(), { tickets: pick([T.passTier1, 2], [T.entry[0], 1]) }, NOW, { channel: "online" });
    const pass = lines.items.find((i) => i.ticketTypeId === T.passTier1)!;
    expect(pass).toMatchObject({ sessionId: null, qty: 2, unitPrice: 500, startsAt: "2026-12-23T16:00:00+05:30", endsAt: "2026-12-26T23:00:00+05:30" });
    expect(lines.subtotal).toBe(1100);
  });

  it("an add-on alone is allowed once the guest holds that day's entry (or a pass), but not for the shared walk-in account", async () => {
    const guest = await makeUser();
    expect(await order(pick([T.dj[0], 1]), { userId: guest.id })).toMatchObject({ error: "addon_needs_entry" });
    const held = await book(guest.id, pick([T.entry[0], 2]), { status: "held", holdExpiresAt: new Date(NOW.getTime() + 600_000).toISOString() });
    expect(await order(pick([T.dj[0], 1]), { userId: guest.id })).toMatchObject({ error: "addon_needs_entry" }); // an unpaid hold isn't entry
    await repo.bookings.update(held.id, { status: "confirmed", holdExpiresAt: null });
    expect(await heldEntry(L, guest.id)).toMatchObject({ pass: false, entryDays: [S1] });
    expect(await order(pick([T.dj[0], 1]), { userId: guest.id })).toEqual({ total: 150, labels: ["1 × DJ on Track · Day 1"] });
    expect(await order(pick([T.dj[1], 1]), { userId: guest.id })).toMatchObject({ error: "addon_needs_entry" });
    expect(await order(pick([T.dj[0], 1]))).toMatchObject({ error: "addon_needs_entry" }); // no userId: only the order counts

    const passHolder = await makeUser();
    await book(passHolder.id, pick([T.passTier1, 1]), { status: "checked_in" });
    expect(await order(pick([T.movie[2], 1]), { userId: passHolder.id })).toEqual({ total: 250, labels: ["1 × Movie Night · Day 3"] });

    const walkIns = await makeUser({ phone: "walkin-h_mumbai_1", name: "Walk-in guests" });
    await book(walkIns.id, pick([T.entry[0], 1]));
    expect(await heldEntry(L, walkIns.id)).toEqual({ pass: false, entryDays: [] });
    expect(await order(pick([T.dj[0], 1]), { userId: walkIns.id })).toMatchObject({ error: "addon_needs_entry" });
  });

  it("the counter channel uses the counter price where one is set", async () => {
    expect(await order(pick([T.entry[0], 2], [T.dj[0], 1]), { channel: "counter" })).toEqual({ total: 2 * 150 + 150, labels: ["2 × Entry · Day 1", "1 × DJ on Track · Day 1"] });
  });

  it("a counter-only item is rejected online and sold at the counter", async () => {
    expect(await order(pick([T.entry[0], 1], [T.kart[0], 1]))).toMatchObject({ error: "wrong_channel", status: 400, message: "Go-Karting ride · Day 1 is only sold at the venue" });
    expect(await order(pick([T.entry[0], 1], [T.kart[0], 1]), { channel: "counter" })).toMatchObject({ total: 350 });
  });

  it("per-type limits: the template's max applies to each ticket type, not the order", async () => {
    // 4 days × 8 tickets is fine (32 in the order, template max 8)…
    expect(await order(T.entry.map((id) => ({ ticketTypeId: id, qty: 8 })))).toMatchObject({ total: 3200 });
    // …9 of one type isn't, nor more than the ticket's own perOrderMax (6 for the pass).
    expect(await order(pick([T.entry[0], 9]))).toMatchObject({ error: "per_order_max", status: 400, message: "Max 8 × Entry · Day 1 per order" });
    expect(await order(pick([T.entry[0], 5], [T.entry[0], 4]))).toMatchObject({ error: "per_order_max" });
    expect(await order(pick([T.passTier1, 7]))).toMatchObject({ error: "per_order_max", message: "Max 6 × Season Pass (first 100) per order" });
    expect(await order(pick([T.entry[0], 9]), { ignoreOrderLimits: true })).toMatchObject({ total: 900 });
  });

  it("stock is enforced per ticket type, counting live bookings", async () => {
    const t = await repo.listings.insertTicketType({ id: newId("t"), listingId: L, sessionId: S2, name: "Bonfire", description: "", price: 50, qty: 3, sold: 1, perOrderMax: 10, isPass: false, kind: "addon", itemKey: "bonfire", counterPrice: null, channel: "both", includes: null });
    expect(await order(pick([T.entry[1], 1], [t.id, 3]))).toMatchObject({ error: "sold_out", status: 409, message: "Only 2 × Bonfire · Day 2 left" });
    const u = await makeUser();
    await book(u.id, pick([T.entry[1], 1], [t.id, 2]));
    expect(await order(pick([T.entry[1], 1], [t.id, 1]))).toMatchObject({ error: "sold_out", message: "Bonfire · Day 2 is sold out" });
    await repo.listings.removeTicketType(t.id);
  });

  it("pass tiers: only the first tier with stock is on sale; when it sells out the next one opens", async () => {
    expect(await order(pick([T.passTier2, 1]))).toMatchObject({ error: "pass_tier_unavailable", status: 409, message: "Season Pass isn't on sale yet: Season Pass (first 100) is still available" });
    expect(await order(pick([T.passTier1, 1]))).toMatchObject({ total: 500 });
    const sold = (await repo.listings.ticketTypeById(T.passTier1))!.sold;
    await repo.listings.updateTicketType(T.passTier1, { sold: 100 });
    try {
      expect(await order(pick([T.passTier1, 1]))).toMatchObject({ error: "pass_tier_unavailable", status: 409, message: "Season Pass (first 100) is sold out. Season Pass is on sale now." });
      expect(await order(pick([T.passTier2, 2], [T.movie[0], 1]))).toMatchObject({ total: 1250 });
      const inv = (await loadInventory([await listing()], NOW)).get(L)!;
      const items = festivalSaleItems(inv.tickets, inv.sessions, { channel: "online", now: NOW });
      expect(items.find((i) => i.ticket.id === T.passTier1)).toMatchObject({ available: false, reason: "sold_out" });
      expect(items.find((i) => i.ticket.id === T.passTier2)).toMatchObject({ available: true, price: 500 });
      expect(items.find((i) => i.ticket.id === T.kart[0])).toMatchObject({ available: false, reason: "wrong_channel" });
      // A row sold only at the venue shows what staff charge there; at the counter, an online-only row shows its online price.
      await repo.listings.updateTicketType(T.kart[0], { counterPrice: 250 });
      await repo.listings.updateTicketType(T.movie[0], { channel: "online", counterPrice: 999 });
      const inv2 = (await loadInventory([await listing()], NOW)).get(L)!;
      expect(festivalSaleItems(inv2.tickets, inv2.sessions, { channel: "online", now: NOW }).find((i) => i.ticket.id === T.kart[0])).toMatchObject({ reason: "wrong_channel", price: 250 });
      expect(festivalSaleItems(inv2.tickets, inv2.sessions, { channel: "counter", now: NOW }).find((i) => i.ticket.id === T.movie[0])).toMatchObject({ reason: "wrong_channel", price: 250 });
    } finally {
      await repo.listings.updateTicketType(T.kart[0], { counterPrice: null });
      await repo.listings.updateTicketType(T.movie[0], { channel: "both", counterPrice: null });
      await repo.listings.updateTicketType(T.passTier1, { sold });
    }
  });

  it("past days can't be bought online; the counter keeps selling until the end of that date", async () => {
    const lateDay2 = new Date("2026-12-24T23:30:00+05:30"); // day 2 ended at 23:00
    expect(await order(pick([T.entry[0], 1]), { now: lateDay2 })).toMatchObject({ error: "session_unavailable", status: 409 });
    expect(await order(pick([T.entry[1], 1]), { now: lateDay2 })).toMatchObject({ error: "session_unavailable", message: "Entry · Day 2 is no longer available online" });
    expect(await order(pick([T.entry[2], 1]), { now: lateDay2 })).toMatchObject({ total: 100 });
    expect(await order(pick([T.entry[1], 1], [T.kart[1], 1]), { now: lateDay2, channel: "counter" })).toMatchObject({ total: 350 });
    expect(await order(pick([T.entry[0], 1]), { now: lateDay2, channel: "counter" })).toMatchObject({ error: "session_unavailable" });
    // A pass stays on sale until the last day ends.
    expect(await order(pick([T.passTier1, 1]), { now: new Date("2026-12-26T22:00:00+05:30") })).toMatchObject({ total: 500 });
    expect(await order(pick([T.passTier1, 1]), { now: new Date("2026-12-26T23:00:01+05:30") })).toMatchObject({ error: "session_unavailable" });
  });

  it("rejects empty orders, unknown tickets, standard tickets and non-festival listings", async () => {
    expect(await order([])).toMatchObject({ error: "empty", status: 400 });
    expect(await order(pick(["t_nope", 1]))).toMatchObject({ error: "unknown_ticket", status: 400 });
    const std = await repo.listings.insertTicketType({ id: newId("t"), listingId: L, sessionId: null, name: "Plain", description: "", price: 10, qty: 10, sold: 0, perOrderMax: 2, isPass: false, kind: "standard", itemKey: null, counterPrice: null, channel: "both", includes: null });
    expect(await order(pick([std.id, 1]))).toMatchObject({ error: "not_festival_ticket", status: 400 });
    await repo.listings.removeTicketType(std.id);
    const plain = await makeListing({ listing: { templateId: "tpl_ticket_multi" } });
    await expect(buildFestivalLines(plain.listing, await tpl(), { tickets: pick([plain.tickets[0].id, 1]) }, NOW, { channel: "online" })).rejects.toMatchObject({ status: 400 });
    await expect(buildFestivalLines(await listing(), await tpl(), { tickets: pick([T.entry[0], 0]) }, NOW, { channel: "online" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("inventory", () => {
  it("an ordinary listing's sessions still sum every non-pass ticket, and its lines are unchanged", async () => {
    const { listing: l, sessions, tickets } = await makeListing({
      listing: { templateId: "tpl_ticket_multi" },
      sessionDays: [3, 4],
      tickets: [{ sessionIndex: 0, qty: 50, sold: 5 }, { sessionIndex: 0, qty: 20 }, { sessionIndex: 1, qty: 30 }, { qty: 10, isPass: true }, { qty: 7 }],
    });
    const u = await makeUser();
    await repo.bookings.insert(bookingRow({ userId: u.id, listingId: l.id, items: [{ ticketTypeId: tickets[1].id, sessionId: sessions[0].id, resourceId: null, startsAt: sessions[0].startsAt, endsAt: sessions[0].endsAt, label: "x", qty: 4, unitPrice: 500 }] }));
    const inv = (await loadInventory([l], NOW)).get(l.id)!;
    expect(inv.tickets.map((t) => t.remaining)).toEqual([45, 16, 30, 10, 7]);
    expect(inv.sessions.map((s) => s.remaining)).toEqual([45 + 16 + 7, 30 + 7]);
    expect(inv.tickets[0]).toMatchObject({ kind: "standard", itemKey: null, counterPrice: null, channel: "both", includes: null });
    const lines = await buildTicketLines(l, await tpl(), { sessionId: sessions[0].id, tickets: pick([tickets[0].id, 2], [tickets[3].id, 1]) }, NOW);
    expect(lines).toMatchObject({ subtotal: 1500, startsAt: sessions[0].startsAt, endsAt: sessions[0].endsAt, session: { id: sessions[0].id, remaining: 68 } });
    expect(lines.items.map((i) => [i.label, i.sessionId, i.qty, i.unitPrice])).toEqual([["Ticket 1", sessions[0].id, 2, 500], ["Ticket 4", null, 1, 500]]);

    // The same tickets on a festival: a day's remaining is its ENTRY stock only.
    await repo.listings.updateTicketType(tickets[0].id, { kind: "entry", itemKey: "entry" });
    await repo.listings.updateTicketType(tickets[1].id, { kind: "addon", itemKey: "dj" });
    await repo.listings.updateTicketType(tickets[2].id, { kind: "entry", itemKey: "entry" });
    const festival = (await repo.listings.setFestival(l.id, { enabled: true, wallet: { enabled: false, cardFee: 0, minTopup: 0, maxTopup: 1000, maxBalance: 1000, leftover: "forfeit" } }))!;
    expect((await loadInventory([festival], NOW)).get(l.id)!.sessions.map((s) => s.remaining)).toEqual([45, 30]);
    // Switched off again, it is an ordinary listing again.
    const off = (await repo.listings.setFestival(l.id, null))!;
    expect((await loadInventory([off], NOW)).get(l.id)!.sessions.map((s) => s.remaining)).toEqual([45 + 16 + 7, 30 + 7]);
  });

  it("the demo festival's days show entry stock, not add-ons or passes", async () => {
    const inv = (await loadInventory([await listing()], NOW)).get(L)!;
    const entryLeft = (i: number) => inv.tickets.find((t) => t.id === T.entry[i])!.remaining;
    expect(inv.sessions.map((s) => s.remaining)).toEqual([0, 1, 2, 3].map(entryLeft));
    expect(inv.sessions.every((s) => s.remaining <= 2000)).toBe(true);
  });
});

describe("entitlements", () => {
  it("ensureEntitlements expands a booking once, however often and concurrently it is called", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.passTier1, 2], [T.entry[0], 1], [T.movie[3], 1], [T.entry[3], 1]));
    const first = await ensureEntitlements(b.id);
    const shape = (rows: typeof first) => rows.map((e) => `${e.kind}:${e.itemKey}:${e.sessionId ?? "any"}:${e.qty}:${e.source}`).sort();
    expect(shape(first)).toEqual([
      "addon:go-karting:any:2:pass",
      "addon:movie-night:any:2:pass",
      `addon:movie-night:${S4}:1:ticket`,
      ...D.sessionIds.map((s) => `entry:entry:${s}:2:pass`),
      `entry:entry:${S1}:1:ticket`,
      `entry:entry:${S4}:1:ticket`,
    ].sort());
    expect(first.every((e) => e.userId === u.id && e.bookingId === b.id && e.listingId === L && e.used === 0)).toBe(true);
    expect(first.find((e) => e.itemKey === "movie-night" && e.sessionId === null)!.label).toBe("Movie Night");

    // Use one, then call again in every way: nothing is duplicated or reset.
    const day1 = first.find((e) => e.sessionId === S1 && e.source === "ticket")!;
    expect(await repo.festival.entitlements.consume(day1.id, 1)).toBe(true);
    const again = await Promise.all(Array.from({ length: 6 }, () => ensureEntitlements(b.id)));
    for (const rows of again) expect(shape(rows)).toEqual(shape(first));
    expect((await ensureEntitlements(b.id)).find((e) => e.id === day1.id)!.used).toBe(1);
    expect(await repo.festival.entitlements.byBooking(b.id)).toHaveLength(9);
    expect(await repo.festival.entitlements.byUserListing(u.id, L)).toHaveLength(9);
  });

  it("concurrent first calls create each row exactly once", async () => {
    const u = await makeUser();
    const b = await book(u.id, pick([T.passTier1, 1], [T.entry[1], 3]));
    const all = await Promise.all(Array.from({ length: 8 }, () => ensureEntitlements(b.id)));
    expect(new Set(all.map((rows) => rows.length))).toEqual(new Set([7]));
    expect(await repo.festival.entitlements.byBooking(b.id)).toHaveLength(7);
  });

  it("only confirmed / checked-in festival bookings get entitlements", async () => {
    const u = await makeUser();
    const held = await book(u.id, pick([T.entry[0], 1]), { status: "held", holdExpiresAt: new Date(NOW.getTime() + 600_000).toISOString() });
    expect(await ensureEntitlements(held.id)).toEqual([]);
    await repo.bookings.update(held.id, { status: "confirmed", holdExpiresAt: null });
    expect(await ensureEntitlements(held.id)).toHaveLength(1);
    expect(await ensureEntitlements("bk_missing")).toEqual([]);
    const plain = await makeListing();
    const pb = await repo.bookings.insert(bookingRow({ userId: u.id, listingId: plain.listing.id, items: [{ ticketTypeId: plain.tickets[0].id, sessionId: plain.sessions[0].id, resourceId: null, startsAt: plain.sessions[0].startsAt, endsAt: plain.sessions[0].endsAt, label: "Ticket 1", qty: 2, unitPrice: 500 }] }));
    expect(await ensureEntitlements(pb.id)).toEqual([]);
  });

  it("guestEntitlements covers all of a guest's bookings; revoke only takes back what is unused", async () => {
    const u = await makeUser();
    const pre = await book(u.id, pick([T.entry[0], 2], [T.movie[0], 2]));
    const extra = await book(u.id, pick([T.dj[0], 1]), LATER, "counter"); // allowed: they hold day 1 entry
    await book(u.id, pick([T.entry[1], 1]), { status: "cancelled" });
    const all = await guestEntitlements(L, u.id);
    expect(all.map((e) => [e.bookingId, e.itemKey, e.qty])).toEqual([[pre.id, "entry", 2], [pre.id, "movie-night", 2], [extra.id, "dj", 1]]);

    await repo.festival.entitlements.consume(all[1].id, 1); // one Movie Night seat used
    await repo.bookings.update(pre.id, { status: "cancelled" });
    const r = await revokeEntitlements(pre.id);
    expect(r.removed.map((e) => e.itemKey)).toEqual(["entry"]);
    expect(r.used).toMatchObject([{ itemKey: "movie-night", qty: 1, used: 1 }]);
    expect((await guestEntitlements(L, u.id)).map((e) => e.itemKey)).toEqual(["dj"]);
    expect(await ensureEntitlements(pre.id)).toHaveLength(1); // cancelled: nothing comes back
  });
});

describe("ops context", () => {
  let owner: OpsContext;
  beforeAll(async () => {
    owner = (await resolveOpsContext((await repo.users.byId(D.ownerUserId))!, L))!;
  });

  it("the host owner is a manager with every permission", async () => {
    expect(owner).toMatchObject({ isManager: true, staff: null, boothIds: null, festival: { enabled: true } });
    expect(owner.permissions).toEqual([...OPS_PERMISSIONS]);
    expect(() => assertOps(owner, "refund", D.booths.food)).not.toThrow();
    expect((await opsEventsFor(owner.user)).find((e) => e.listingId === L)).toMatchObject({ title: "Winter Carnival", venueName: "Carnival Grounds", startsAt: "2026-12-23T16:00:00+05:30", endsAt: "2026-12-26T23:00:00+05:30", walletEnabled: true });
  });

  it("a host member is a manager only when the listing is in their scope", async () => {
    const inScope = await makeUser();
    const outOfScope = await makeUser();
    await repo.members.insert({ id: newId("hm"), hostId: D.hostId, userId: inScope.id, phone: inScope.phone, name: "A", role: "manager", status: "active", invitedBy: D.ownerUserId, createdAt: NOW.toISOString(), scope: [L] });
    await repo.members.insert({ id: newId("hm"), hostId: D.hostId, userId: outOfScope.id, phone: outOfScope.phone, name: "B", role: "manager", status: "active", invitedBy: D.ownerUserId, createdAt: NOW.toISOString(), scope: ["l_mumbai_09"] });
    expect(await resolveOpsContext(inScope, L)).toMatchObject({ isManager: true });
    expect(await resolveOpsContext(outOfScope, L)).toBeNull();
    expect((await opsEventsFor(outOfScope)).map((e) => e.listingId)).not.toContain(L);
  });

  it("event staff are matched by phone on first use, then by account; their permissions and booths apply", async () => {
    const gate = await makeUser({ phone: D.staff.gate.phone, name: "Gita" });
    expect((await opsEventsFor(gate)).map((e) => e.listingId)).toEqual([L]);
    const ctx = (await resolveOpsContext(gate, L))!;
    expect(ctx).toMatchObject({ isManager: false, permissions: ["scan", "lookup"], boothIds: [D.booths.gate], staff: { userId: gate.id } });
    expect((await repo.festival.staff.byUser(gate.id)).map((s) => s.id)).toEqual([D.staff.gate.id]);
    expect((await resolveOpsContext(gate, L))!.staff!.id).toBe(D.staff.gate.id);

    expect(() => assertOps(ctx, "scan", D.booths.gate)).not.toThrow();
    expect(() => assertOps(ctx, "scan")).not.toThrow();
    expect(() => assertOps(ctx, "charge")).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => assertOps(ctx, "scan", D.booths.food)).toThrow(expect.objectContaining({ status: 403 }));
    expect(await opsBooth(ctx, D.booths.gate, "scan")).toMatchObject({ name: "Main Gate", type: "gate" });
    await expect(opsBooth(ctx, D.booths.food)).rejects.toMatchObject({ status: 403 });
    await expect(opsBooth(ctx, "bt_nope")).rejects.toMatchObject({ status: 404 });

    await repo.festival.staff.update(D.staff.gate.id, { status: "removed" });
    expect(await resolveOpsContext(gate, L)).toBeNull();
    expect(await opsEventsFor(gate)).toEqual([]);
    await repo.festival.staff.update(D.staff.gate.id, { status: "active" });
  });

  it("strangers, and listings that aren't festivals, have no context", async () => {
    expect(await resolveOpsContext(await makeUser(), L)).toBeNull();
    expect(await resolveOpsContext(owner.user, "l_mumbai_09")).toBeNull();
    expect(await resolveOpsContext(owner.user, "l_nope")).toBeNull();
  });

  it("withOpsRequest runs an action once per key and replays its result", async () => {
    const card = await repo.festival.cards.insert({ id: newId("wc"), listingId: L, uid: "IDEM0001", userId: null, bookingId: null, holderName: null, holderPhone: null, status: "active", issuedBy: owner.user.id, issuedBoothId: null, issuedAt: NOW.toISOString(), replacedById: null });
    let runs = 0;
    const topup = (key: string) =>
      withOpsRequest(owner, key, "topup", async () => {
        runs++;
        const balance = await repo.festival.balances.credit(card.id, CASH_PURSE, 200);
        const entry = await repo.festival.ledger.insert({ id: newId("wl"), listingId: L, cardId: card.id, purse: CASH_PURSE, type: "topup", amount: 200, balanceAfter: balance, collected: 200, method: "cash", boothId: null, operatorId: owner.user.id, note: null, items: null, refId: null, bookingId: null, day: "2026-12-23", requestId: key, createdAt: NOW.toISOString(), tax: null, discount: null, orderNo: null });
        return { balance, entryId: entry.id };
      });
    const key = newId("idem");
    const a = await topup(key);
    const b = await topup(key);
    expect(a).toEqual({ balance: 200, entryId: expect.any(String) });
    expect(b).toEqual(a);
    expect(runs).toBe(1);
    expect(await repo.festival.balances.get(card.id, CASH_PURSE)).toBe(200);
    expect(await repo.festival.ledger.byRequest(L, key)).toHaveLength(1);

    // The same key fired several times at once (a double tap, a retry racing the original).
    const key2 = newId("idem");
    const results = await Promise.all(Array.from({ length: 6 }, () => topup(key2)));
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(await repo.festival.balances.get(card.id, CASH_PURSE)).toBe(400);
    expect(await repo.festival.ledger.byRequest(L, key2)).toHaveLength(1);

    await expect(withOpsRequest(owner, key, "charge", async () => "x")).rejects.toMatchObject({ status: 409, code: "idempotency_mismatch" });
  });

  it("a failed action changes nothing and frees its key", async () => {
    const card = await repo.festival.cards.insert({ id: newId("wc"), listingId: L, uid: "IDEM0002", userId: null, bookingId: null, holderName: null, holderPhone: null, status: "active", issuedBy: owner.user.id, issuedBoothId: null, issuedAt: NOW.toISOString(), replacedById: null });
    const key = newId("idem");
    await expect(
      withOpsRequest(owner, key, "charge", async () => {
        await repo.festival.balances.credit(card.id, CASH_PURSE, 50);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await repo.festival.balances.get(card.id, CASH_PURSE)).toBe(0);
    expect(await repo.festival.opsRequests.get(L, key)).toBeNull();
    expect(await withOpsRequest(owner, key, "charge", async () => ({ ok: true }))).toEqual({ ok: true });
  });

  it("guestView aggregates a guest's bookings, entitlements and cards", async () => {
    const u = await makeUser({ name: "Riya Sharma" });
    const pre = await book(u.id, pick([T.entry[0], 2], [T.entry[3], 2], [T.dj[0], 1], [T.movie[3], 1]));
    const extra = await book(u.id, pick([T.passTier1, 1]), { amountDue: 500, paymentMethod: "pay_later", ...LATER }, "counter");
    const cancelled = await book(u.id, pick([T.entry[1], 1]), { status: "cancelled" });
    const card = await repo.festival.cards.insert({ id: newId("wc"), listingId: L, uid: "GUEST001", userId: u.id, bookingId: pre.id, holderName: "Riya", holderPhone: null, status: "active", issuedBy: owner.user.id, issuedBoothId: D.booths.desk, issuedAt: NOW.toISOString(), replacedById: null });
    await repo.festival.balances.credit(card.id, CASH_PURSE, 350);
    await repo.festival.balances.credit(card.id, "item:movie-night", 1);

    const day1 = new Date("2026-12-23T18:00:00+05:30");
    const v = (await guestView(owner, { bookingId: extra.id }, day1))!;
    expect(v).toMatchObject({ id: extra.id, code: extra.code, status: "confirmed", name: "Riya", phone: "9811111111", amountDue: 500 });
    expect(v.bookingIds).toEqual([pre.id, extra.id]);
    expect(v.entries.map((e) => [e.dayLabel, e.qty, e.source, e.validToday])).toEqual([
      ["Day 1", 2, "ticket", true], ["Day 1", 1, "pass", true], ["Day 2", 1, "pass", false], ["Day 3", 1, "pass", false], ["Day 4", 2, "ticket", false], ["Day 4", 1, "pass", false],
    ]);
    expect(v.entryToday).toMatchObject({ bookingId: pre.id, sessionId: S1, remaining: 2 });
    expect(v.addons.map((e) => [e.itemKey, e.dayLabel, e.remaining, e.validToday])).toEqual([
      ["dj", "Day 1", 1, true], ["movie-night", "Day 4", 1, false], ["go-karting", null, 1, true], ["movie-night", null, 1, true],
    ]);
    expect(v.cards).toEqual([{ id: card.id, uid: "GUEST001", status: "active", holderName: "Riya", cash: 350 }]);

    // Admit the two day tickets: today's entry falls over to the pass, which still has a place.
    await repo.festival.entitlements.consume(v.entryToday!.id, 2);
    expect((await guestView(owner, { userId: u.id }, day1))!).toMatchObject({ id: pre.id, entryToday: { source: "pass", remaining: 1 } });
    // Outside the event days nothing is valid today.
    const before = (await guestView(owner, { userId: u.id }, NOW))!;
    expect(before.entryToday).toBeNull();
    expect(before.addons.every((a) => !a.validToday)).toBe(true);
    // A cancelled QR still resolves to the guest, with its own status.
    expect((await guestView(owner, { bookingId: cancelled.id }, day1))!).toMatchObject({ id: cancelled.id, status: "cancelled", bookingIds: [pre.id, extra.id] });
    // Not this event, or no confirmed booking.
    expect(await guestView(owner, { bookingId: "bk_nope" }, day1)).toBeNull();
    expect(await guestView(owner, { userId: (await makeUser()).id }, day1)).toBeNull();
  });

  it("the shared walk-in account is never aggregated", async () => {
    const walkIns = (await repo.users.byPhone("walkin-h_mumbai_1")) ?? (await makeUser({ phone: "walkin-h_mumbai_1", name: "Walk-in guests" }));
    const a = await book(walkIns.id, pick([T.entry[0], 1]), { attendee: { name: "Stranger A", phone: "", answers: {} } }, "counter");
    const b = await book(walkIns.id, pick([T.entry[0], 3]), { attendee: { name: "Stranger B", phone: "", answers: {} } }, "counter");
    const cardB = await repo.festival.cards.insert({ id: newId("wc"), listingId: L, uid: "WALKIN0B", userId: walkIns.id, bookingId: b.id, holderName: "Stranger B", holderPhone: null, status: "active", issuedBy: owner.user.id, issuedBoothId: null, issuedAt: NOW.toISOString(), replacedById: null });
    const v = (await guestView(owner, { bookingId: a.id }, NOW))!;
    expect(v).toMatchObject({ name: "Stranger A", phone: "", bookingIds: [a.id], cards: [] });
    expect(v.entries.map((e) => e.qty)).toEqual([1]);
    expect((await guestView(owner, { bookingId: b.id }, NOW))!.cards.map((c) => c.id)).toEqual([cardB.id]);
    expect(await guestView(owner, { userId: walkIns.id }, NOW)).toBeNull();
    expect(await guestEntitlements(L, walkIns.id)).toEqual([]);
    expect((await guestEntitlements(L, walkIns.id, { bookingId: b.id })).map((e) => e.qty)).toEqual([3]);
  });
});
