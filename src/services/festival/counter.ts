import "server-only";
import type { z } from "zod";
import {
  type Booth, type FoodBill, type FoodBillPart, type LedgerLine, type LedgerTax, type OpsFoodBill, type OpsFoodBillSchema, type OpsFoodBillsPage, type OpsFoodGuest, type OpsFoodGuestSchema, type OpsRefundSchema,
} from "@/contracts";
import { phoneKey, tagLabel } from "@/lib/discounts/engine";
import { priceCounterBill } from "@/lib/festival/counter-bill";
import { newId } from "@/lib/crypto";
import { LOOKUP_HINT } from "@/lib/ops/lookup";
import { repo } from "@/repositories";
import { moneyParts, splitWords } from "@/lib/split-payment";
import { checkedCash } from "../split";
import { badRequest, forbidden, notFound } from "../errors";
import { readLookup } from "../lookup";
import { isSharedWalkIn, opsDay } from "./config";
import { guestBookings } from "./entitlements";
import { ticketLines } from "./guest";
import { ENTITLED } from "./lines";
import { assertOps, canWorkBooth, opsBooth, withOpsRequest, type OpsContext } from "./ops-context";
import { assertTotal, assertVersion, opsError, r2, staleCatalog } from "./state";
import { tagKeysFor } from "./tags";
import { opsNames, stallRules, writeOpsEvent } from "./wallet";

/**
 * The central food billing counter (booth type `billing`): one order across every food stall, paid in
 * money, with a kitchen ticket per stall. See "Central food billing counter" in contracts/festival.
 *
 * Nothing here needs a tap card or the wallet. A bill is priced stall by stall (`priceCounterBill`,
 * the same function the screen uses), every stall on it takes its own next order number, and the bill
 * and its parts are written in the request's one transaction (`withOpsRequest`), so a retry returns
 * the stored bill instead of billing twice.
 */

export const FOOD_BILLS_PAGE_SIZE = 20;

/** The guest's number as discounts are keyed, and the name to print, from a booking of this event. */
async function bookingGuest(ctx: OpsContext, bookingId: string) {
  const booking = await repo.bookings.byId(bookingId);
  if (!booking || booking.listingId !== ctx.listing.id) return null;
  const user = await repo.users.byId(booking.userId);
  const shared = isSharedWalkIn(user);
  return {
    booking,
    userId: shared || !user ? null : user.id,
    phone: phoneKey(booking.attendee?.phone) ?? (shared ? null : phoneKey(user?.phone)),
    name: booking.attendee?.name || (shared ? null : user?.name ?? null) || null,
  };
}

/**
 * Who the bill is for: a booking ID (scanned or typed, in any form lib/ops/lookup.ts reads) or a mobile number.
 * Read-only. Answers with the guest's member tags (so the screen can show the VIP price before taking money) and
 * what they bought. A number nobody has booked with is still a guest: a tag sits on a number, with or without a
 * booking. A number is one guest here (its account's bookings): the discount follows the number, not a booking.
 */
export async function foodGuest(ctx: OpsContext, input: z.infer<typeof OpsFoodGuestSchema>): Promise<OpsFoodGuest> {
  assertOps(ctx, "bill");
  const listingId = ctx.listing.id;
  const lines = async (userId: string | null, bookingId: string) => {
    const [sessions, tickets] = await Promise.all([repo.listings.sessions([listingId]), repo.listings.ticketTypes([listingId])]);
    const bookings = userId ? await guestBookings(listingId, userId, bookingId) : [];
    const own = bookings.length ? bookings : [await repo.bookings.byId(bookingId)].filter((b): b is NonNullable<typeof b> => !!b && ENTITLED.includes(b.status));
    return ticketLines(own, tickets, sessions);
  };
  const q = await readLookup(input.query);
  if (!q) throw badRequest(LOOKUP_HINT);
  if (q.by === "code") {
    const found = await repo.bookings.byCode(q.value);
    const g = found ? await bookingGuest(ctx, found.id) : null;
    if (!g) throw notFound("No booking with that ID for this event");
    if (!ENTITLED.includes(g.booking.status)) throw opsError("booking_invalid", "That booking isn't confirmed");
    const tagKeys = await tagKeysFor(ctx, g.phone);
    return { by: "code", phone: g.phone, name: g.name, bookingId: g.booking.id, bookingCode: g.booking.code, tagKeys, memberTags: tagKeys.map(tagLabel).sort(), tickets: await lines(g.userId, g.booking.id) };
  }
  const phone = q.value;
  const account = await repo.users.byPhone(phone);
  const real = account && !isSharedWalkIn(account) ? account : null;
  const bookings = real ? await guestBookings(listingId, real.id) : [];
  const tagKeys = await tagKeysFor(ctx, phone);
  return {
    by: "phone", phone, name: bookings[0]?.attendee?.name || real?.name || null, bookingId: bookings[0]?.id ?? null, bookingCode: bookings[0]?.code ?? null,
    tagKeys, memberTags: tagKeys.map(tagLabel).sort(), tickets: bookings.length ? await lines(real!.id, bookings[0].id) : [],
  };
}

/** A stored bill as the staff screens show it. `stallId` keeps only that stall's part (a stall never sees the rest of the order's money). */
async function billViews(ctx: OpsContext, bills: FoodBill[], stallId?: string): Promise<OpsFoodBill[]> {
  const names = await opsNames(ctx, bills.flatMap((b) => [b.operatorId, ...(b.refund ? [b.refund.operatorId] : [])]));
  const codes = new Map<string, string>();
  for (const id of new Set(bills.map((b) => b.bookingId).filter((x): x is string => !!x))) {
    const b = await repo.bookings.byId(id);
    if (b) codes.set(id, b.code);
  }
  const tags = new Map<string, string[]>();
  for (const phone of new Set(bills.map((b) => b.phone).filter((x): x is string => !!x))) tags.set(phone, (await tagKeysFor(ctx, phone)).map(tagLabel).sort());
  return bills.map((b) => {
    const parts = stallId ? b.parts.filter((p) => p.boothId === stallId) : b.parts;
    const own = stallId ? { listed: r2(parts.reduce((s, p) => s + p.listed, 0)), discount: r2(parts.reduce((s, p) => s + (p.discount?.amount ?? 0), 0)), total: r2(parts.reduce((s, p) => s + p.total, 0)) } : {};
    return {
      ...b, ...own, parts,
      // A stall sees the order, not who paid or what they said at the counter.
      ...(stallId ? { phone: null, bookingId: null, manual: null, cashPart: null } : {}),
      boothName: names.booth(b.boothId), operatorName: names.operator(b.operatorId), bookingCode: !stallId && b.bookingId ? codes.get(b.bookingId) ?? null : null,
      memberTags: !stallId && b.phone ? tags.get(b.phone) ?? [] : [],
      refund: b.refund ? { at: b.refund.at, note: b.refund.note, operatorName: names.operator(b.refund.operatorId) } : null,
    };
  });
}

/**
 * Take an order at the billing counter and the money for it.
 * Items are priced here, by id, from the menus of this event's active food stalls; the counter may bill
 * for every stall, whichever booths its operator is assigned to. The guest (number and / or booking) only
 * decides member discounts, and their tags are read here, never taken from the device.
 */
export async function createFoodBill(ctx: OpsContext, input: z.infer<typeof OpsFoodBillSchema>, now = new Date()): Promise<OpsFoodBill> {
  assertOps(ctx, "bill", input.boothId);
  if (input.manual) assertOps(ctx, "discount");
  const picked = new Map<string, number>();
  for (const i of input.items) picked.set(i.itemId, (picked.get(i.itemId) ?? 0) + i.qty);
  const bill = await withOpsRequest(ctx, input.idempotencyKey, "food_bill", async () => {
    const counter = await opsBooth(ctx, input.boothId, "bill");
    if (counter.type !== "billing") throw opsError("wrong_booth", `${counter.name} isn't a billing counter`);
    await assertVersion(ctx, input.version, now);

    const listingId = ctx.listing.id;
    const [menu, booths] = await Promise.all([repo.festival.boothItems.byIds([...picked.keys()]), repo.festival.booths.listByListing(listingId, { activeOnly: true })]);
    const stalls = new Map<string, { booth: Booth; lines: LedgerLine[] }>();
    for (const [itemId, qty] of picked) {
      const item = menu.find((m) => m.id === itemId);
      const booth = item ? booths.find((b) => b.id === item.boothId && b.type === "fnb") : undefined;
      // Off the menu, or its stall closed, since the device last looked: its list is out of date.
      if (!item || !item.active || item.listingId !== listingId || !booth) throw await staleCatalog(ctx, now, "The menu changed. Check the order and confirm again.");
      if (!stalls.has(booth.id)) stalls.set(booth.id, { booth, lines: [] });
      stalls.get(booth.id)!.lines.push({ itemId: item.id, name: item.name, qty, unitPrice: item.price });
    }
    const ordered = [...stalls.values()].sort((a, b) => a.booth.sort - b.booth.sort || (a.booth.id < b.booth.id ? -1 : 1));
    const listedOf = (lines: LedgerLine[]) => r2(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0));

    // The guest: a booking of this event and / or a number. The number is what member tags hang on.
    const fromBooking = input.bookingId ? await bookingGuest(ctx, input.bookingId) : null;
    if (input.bookingId && !fromBooking) throw notFound("Booking not found for this event");
    const phone = phoneKey(input.phone) ?? fromBooking?.phone ?? null;
    const rules = await stallRules(listingId, ctx.host.id);
    const hostTags = !input.manual && phone && rules.some((r) => r.audience === "tag") ? await tagKeysFor(ctx, phone) : [];
    const priced = priceCounterBill(ordered.map((s) => ({ booth: s.booth, listed: listedOf(s.lines) })), rules, { listingId, hostId: ctx.host.id }, { hostTags, manual: input.manual ?? null });
    if (priced.listed <= 0) throw badRequest("There is nothing to bill");
    await assertTotal(ctx, input.expectedTotal, priced.total, now);

    const cashPart = checkedCash(input.method, input.cashPart, priced.total);

    // Numbers are taken last, once nothing can fail: a refused bill doesn't use any up.
    const id = newId("fb");
    const parts: FoodBillPart[] = [];
    for (const [i, s] of ordered.entries()) {
      const p = priced.parts[i];
      const tax: LedgerTax | null = s.booth.gstRate > 0 ? { rate: s.booth.gstRate, inclusive: s.booth.gstInclusive, taxable: p.taxable, gst: p.gst } : null;
      parts.push({ id: `${id}_${String(i + 1).padStart(2, "0")}`, billId: id, boothId: s.booth.id, boothName: s.booth.name, orderNo: await repo.festival.booths.nextOrderNo(s.booth.id), items: s.lines, listed: p.listed, discount: p.discount, tax, total: p.total });
    }
    const stored = await repo.festival.foodBills.insert({
      id, listingId, billNo: await repo.festival.booths.nextOrderNo(counter.id), boothId: counter.id, operatorId: ctx.user.id, phone, guestName: input.guestName || fromBooking?.name || null,
      bookingId: fromBooking?.booking.id ?? null, method: input.method, ...(cashPart === null ? {} : { cashPart }), listed: priced.listed, discount: priced.discount, manual: input.manual ?? null, total: priced.total,
      note: input.note || null, day: await opsDay(ctx.listing, now), requestId: input.idempotencyKey, createdAt: now.toISOString(), refund: null, parts,
    });
    // A discount given by hand is a decision someone made: it goes in the activity log under their name.
    if (input.manual) await writeOpsEvent({ ctx, now, boothId: counter.id }, "food_discount", { bookingId: stored.bookingId }, { billId: id, billNo: stored.billNo, note: input.manual.note, summary: `Discount by hand on bill #${stored.billNo}: ${input.manual.kind === "pct" ? `${input.manual.value}%` : `₹${input.manual.value}`} (₹${priced.discount} off) · ${input.manual.note}` });
    return stored;
  });
  return (await billViews(ctx, [bill]))[0];
}

/** A food stall's own staff (they bill there or keep its menu) may see the orders sent to it. */
async function stallAccess(ctx: OpsContext, stallId: string): Promise<Booth> {
  const booth = await opsBooth(ctx, stallId);
  if (booth.type !== "fnb") throw opsError("wrong_booth", `${booth.name} isn't a food stall`);
  if (!ctx.permissions.some((p) => p === "charge" || p === "menu" || p === "bill")) throw forbidden("You don't have permission to do that at this event");
  return booth;
}

/**
 * A page of bills, newest first: at a billing counter (`boothId`) every bill it made; at a food stall
 * the orders sent to it, with only that stall's part and no payment details.
 */
export async function foodBills(ctx: OpsContext, opts: { boothId?: string | null; day?: string | null; q?: string | null; status?: string | null; page?: number; pageSize?: number }): Promise<OpsFoodBillsPage> {
  if (!opts.boothId) throw badRequest("Choose a booth");
  if (opts.day && !/^\d{4}-\d{2}-\d{2}$/.test(opts.day)) throw badRequest("Use a date like 2026-12-23");
  const booth = await opsBooth(ctx, opts.boothId);
  const stall = booth.type === "fnb";
  if (stall) await stallAccess(ctx, booth.id);
  else {
    if (booth.type !== "billing") throw opsError("wrong_booth", `${booth.name} isn't a billing counter`);
    assertOps(ctx, "bill", booth.id);
  }
  const status = opts.status === "paid" || opts.status === "refunded" ? opts.status : "all";
  const pageSize = Math.min(50, Math.max(1, Math.floor(opts.pageSize || FOOD_BILLS_PAGE_SIZE)));
  const page = Math.min(10_000, Math.max(1, Math.floor(opts.page || 1)));
  const { bills, total, all } = await repo.festival.foodBills.page(ctx.listing.id, {
    ...(stall ? { stallId: booth.id } : { counterId: booth.id }), day: opts.day || undefined, q: opts.q?.trim().slice(0, 60) || undefined, status, limit: pageSize, offset: (page - 1) * pageSize,
  });
  const worth = (b: FoodBill) => (stall ? r2(b.parts.filter((p) => p.boothId === booth.id).reduce((s, p) => s + p.total, 0)) : b.total);
  const gross = r2(all.reduce((s, b) => s + worth(b), 0));
  const back = all.filter((b) => b.refund);
  const taken = all.filter((b) => !b.refund).flatMap((b) => moneyParts(b.method, b.cashPart, b.total));
  const cancelled = r2(back.reduce((s, b) => s + worth(b), 0));
  return {
    bills: await billViews(ctx, bills, stall ? booth.id : undefined),
    total, page, pageSize,
    stats: {
      bills: all.length, gross, cancelledBills: back.length, cancelled, sales: r2(gross - cancelled),
      // How the money came in is the counter's business, not a stall's.
      byMethod: stall ? [] : (["cash", "upi", "card"] as const).map((method) => ({ method, amount: r2(taken.filter((p) => p.method === method).reduce((s, p) => s + p.amount, 0)) })).filter((m) => m.amount > 0),
    },
  };
}

/**
 * Cancel a bill: every stall's part is voided and the counter hands the money back the way it was paid.
 * With `refund` anywhere; with `bill` at the counter that made it. Once only.
 */
export async function refundFoodBill(ctx: OpsContext, billId: string, input: z.infer<typeof OpsRefundSchema>, now = new Date()): Promise<OpsFoodBill> {
  const bill = await withOpsRequest(ctx, input.idempotencyKey, "food_refund", async () => {
    const found = await repo.festival.foodBills.byId(billId);
    if (!found || found.listingId !== ctx.listing.id) throw notFound("That bill wasn't found for this event");
    if (!ctx.permissions.includes("refund") && !(ctx.permissions.includes("bill") && canWorkBooth(ctx, found.boothId))) throw forbidden("You can only cancel bills made at your own counter");
    const refund = { at: now.toISOString(), note: input.note, operatorId: ctx.user.id, day: await opsDay(ctx.listing, now) };
    if (!(await repo.festival.foodBills.refund(found.id, refund))) throw opsError("already_refunded", "That bill was already cancelled");
    await writeOpsEvent({ ctx, now, boothId: found.boothId }, "food_refund", { bookingId: found.bookingId }, { billId: found.id, billNo: found.billNo, total: found.total, method: found.method, ...(found.cashPart == null ? {} : { cashPart: found.cashPart }), note: input.note, summary: `Food bill #${found.billNo} cancelled · ${found.method === "split" ? `${splitWords(found.cashPart, found.total)} back` : `₹${found.total} back by ${found.method}`} · ${input.note}` });
    return { ...found, refund };
  });
  return (await billViews(ctx, [bill]))[0];
}
