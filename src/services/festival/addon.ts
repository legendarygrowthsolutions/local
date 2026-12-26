import "server-only";
import type { z } from "zod";
import type { Booth, OpsAddonFindResult, OpsAddonFindSchema, OpsAddonGuest, OpsAddonSellResult, OpsAddonSellSchema, OpsAddonUseResult, OpsAddonUseSchema, OpsBookingView, OpsEntitlementView } from "@/contracts";
import { repo } from "@/repositories";
import { newId } from "@/lib/crypto";
import { ServiceError, notFound } from "../errors";
import { searchGuests } from "./boxoffice";
import { opsDay, sessionDay, todaySession } from "./config";
import { guestView } from "./guest";
import { ENTITLED } from "./lines";
import { assertOps, opsBooth, withOpsRequest, type OpsContext } from "./ops-context";
import { counterSale, saleAccount } from "./sales";
import { opsError } from "./state";
import { freshWallet } from "./wallet";

/**
 * Event stalls (a movie hall, a ride) at an event run WITHOUT tap cards: the guest shows the same ticket QR
 * the gate scans, and the stall takes units of its add-on straight from what they bought.
 *
 * - Finding a guest (`addonGuests`) changes nothing; `useAddon` takes the units, once per request.
 * - What counts: add-on units of the stall's item for today, then any-day ones (the credits inside a pass or
 *   membership), in that order. Units whose booking still has money to collect can't be used.
 * - Nothing is sold here: there is no card to take money from, so a guest who is short goes to the box office.
 * - With tap cards switched on, stalls take credits from the card (`useCredit`) and this is refused.
 * Each use is a `use` redemption at the stall, which is what the stats and activity log read.
 */

const ACTIVITY = "activity";
const units = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

/** The stall, checked: an event stall this operator bills at, with an item set, at an event without tap cards. */
async function stall(ctx: OpsContext, boothId: string): Promise<Booth & { itemKey: string }> {
  const booth = await opsBooth(ctx, boothId, "charge");
  if (booth.type !== ACTIVITY || !booth.itemKey) throw opsError("wrong_booth", `${booth.name} doesn't take add-ons`);
  // Read fresh, so a retry of a use made before cards were switched on still gets its stored answer (see `withOpsRequest`).
  if ((await freshWallet(ctx)).enabled) throw opsError("wrong_booth", "Tap cards are on at this event: tap the guest's card instead");
  return booth as Booth & { itemKey: string };
}

/** Units of the stall's item this guest can use right now, in the order they are taken: today's first, then any-day ones. Unpaid bookings left out. */
async function usable(view: OpsBookingView, itemKey: string): Promise<{ mine: OpsEntitlementView[]; open: OpsEntitlementView[]; unpaid: number; due: number }> {
  const mine = view.addons.filter((e) => e.itemKey === itemKey);
  const now = mine.filter((e) => e.validToday && e.remaining > 0).sort((a, b) => Number(!a.sessionId) - Number(!b.sessionId));
  const due = new Map<string, number>();
  for (const id of new Set(now.map((e) => e.bookingId))) due.set(id, (await repo.bookings.byId(id))?.amountDue ?? 0);
  const open = now.filter((e) => (due.get(e.bookingId) ?? 0) <= 0);
  const owing = now.filter((e) => (due.get(e.bookingId) ?? 0) > 0);
  return { mine, open, unpaid: owing.reduce((s, e) => s + e.remaining, 0), due: owing.length ? due.get(owing[0].bookingId) ?? 0 : 0 };
}

async function guestAt(ctx: OpsContext, booth: Booth & { itemKey: string }, view: OpsBookingView, now: Date): Promise<OpsAddonGuest> {
  const eventOn = todaySession(await repo.listings.sessions([booth.listingId]), now, ctx.festival.dayEndsMins) !== null;
  const { mine, open, unpaid, due } = await usable(view, booth.itemKey);
  const available = open.reduce((s, e) => s + e.remaining, 0);
  const todays = mine.filter((e) => e.validToday);
  const otherDays = [...new Set(mine.filter((e) => !e.validToday && e.remaining > 0).map((e) => e.dayLabel).filter(Boolean))];
  let verdict: OpsAddonGuest["verdict"];
  let message: string;
  if (!ENTITLED.includes(view.status as (typeof ENTITLED)[number])) {
    verdict = "invalid";
    message = view.status === "cancelled" || view.status === "refunded" ? "This booking was cancelled" : "This booking isn't paid for yet";
  } else if (available > 0) {
    verdict = "ok";
    message = `${available} left for ${booth.name}`;
  } else if (unpaid > 0) {
    verdict = "unpaid";
    message = `Not paid: ₹${due} is still to be collected on this booking. Send them to the box office first.`;
  } else if (!eventOn) {
    // Nothing is usable on a day the event isn't on, any-day credits included: say that, not that they hold nothing.
    verdict = "none";
    message = mine.some((e) => e.remaining > 0) ? `The event isn't on today. What this guest holds for ${booth.name} can be used on an event day.` : "The event isn't on today.";
  } else if (todays.length) {
    verdict = "used";
    message = `Already used: all ${todays.reduce((s, e) => s + e.qty, 0)} for ${booth.name} are gone`;
  } else {
    verdict = "none";
    message = otherDays.length ? `Nothing for ${booth.name} today. This guest has it for ${otherDays.join(", ")}.` : `Nothing for ${booth.name} on this ticket.`; // the stall screen adds where to get one (here, or the box office)
  }
  return {
    bookingId: view.id, bookingCode: view.code, name: view.name, phone: view.phone, memberTags: view.memberTags, verdict, message,
    available: verdict === "ok" ? available : 0,
    lines: mine.map((e) => ({ label: e.label, dayLabel: e.dayLabel, qty: e.qty, remaining: e.remaining, validToday: e.validToday })),
  };
}

/** Who is at the stall: a scanned or typed booking code, or a mobile number (which can match more than one guest). Changes nothing. */
export async function addonGuests(ctx: OpsContext, input: z.infer<typeof OpsAddonFindSchema>, now = new Date()): Promise<OpsAddonFindResult> {
  const booth = await stall(ctx, input.boothId);
  const found = await searchGuests(ctx, { query: input.query }, now);
  if (!found.guests.length && found.by === "code") throw notFound("No booking with that ID for this event");
  const guests: OpsAddonGuest[] = [];
  for (const view of found.guests) guests.push(await guestAt(ctx, booth, view, now));
  // Someone who can use one now comes first.
  return { item: booth.name, guests: guests.sort((a, b) => Number(b.verdict === "ok") - Number(a.verdict === "ok")), phone: found.by === "phone" && !guests.length ? found.phone : null };
}

/**
 * Take `qty` units of the stall's add-on from this guest. All or nothing: fewer left than asked for (or money still
 * to collect, or a cancelled booking) takes none.
 */
export async function useAddon(ctx: OpsContext, input: z.infer<typeof OpsAddonUseSchema>, now = new Date()): Promise<OpsAddonUseResult> {
  return withOpsRequest(ctx, input.idempotencyKey, "use_addon", async () => {
    const booth = await stall(ctx, input.boothId);
    const listingId = ctx.listing.id;
    const view = await guestView(ctx, { bookingId: input.bookingId }, now);
    if (!view) throw notFound("That booking isn't for this event");
    if (!ENTITLED.includes(view.status as (typeof ENTITLED)[number])) throw opsError("booking_invalid", "That booking isn't confirmed");
    const { open, unpaid, due } = await usable(view, booth.itemKey);
    const available = open.reduce((s, e) => s + e.remaining, 0);
    if (available < input.qty) {
      if (!available && unpaid > 0) throw opsError("payment_due", `₹${due} is still to be paid on this booking. Collect it at the box office first.`, { amountDue: due, bookingId: view.id });
      throw opsError("not_enough_left", available ? `Only ${units(available)} left for ${booth.name}: ${input.qty} asked for` : `Nothing left for ${booth.name} on this ticket`, { remaining: available });
    }
    const day = await opsDay(ctx.listing, now);
    let left = input.qty;
    for (const e of open) {
      if (left <= 0) break;
      const n = Math.min(e.remaining, left);
      // Lost a race for the same unit (two devices, one ticket): refuse, which undoes anything taken in this request.
      if (!(await repo.festival.entitlements.consume(e.id, n))) throw new ServiceError(409, "conflict", "This ticket was used just now. Scan it again.");
      await repo.festival.redemptions.insert({ id: newId("rd"), entitlementId: e.id, bookingId: e.bookingId, listingId, kind: "use", qty: n, boothId: booth.id, operatorId: ctx.user.id, cardId: null, day, requestId: input.idempotencyKey, createdAt: now.toISOString() });
      left -= n;
    }
    const after = await guestView(ctx, { bookingId: input.bookingId }, now);
    return { taken: { qty: input.qty, label: booth.name }, guest: await guestAt(ctx, booth, after ?? view, now) };
  });
}

/**
 * Sell the stall's add-on and use it on the spot: someone walks up without one, pays cash / UPI / card at the
 * stall, and goes in. To a guest already found (`bookingId`) or a new person by mobile number.
 *
 * - Needs the `sell` permission at this stall, on top of `charge` (the organiser decides who handles money).
 * - The ticket is the stall's item for TODAY at the counter price; refused on a day the event isn't on, or sold out.
 * - It is an ordinary counter sale (a confirmed booking under that number, in the handover and the sales stats at this
 *   stall), followed by a `use` of every unit sold. The buyer's own entry isn't checked: they are already inside.
 * - The organiser's ticket discounts apply as at the box office (`discount_applies` asks to confirm the lower total).
 */
export async function sellAddon(ctx: OpsContext, input: z.infer<typeof OpsAddonSellSchema>, now = new Date()): Promise<OpsAddonSellResult> {
  assertOps(ctx, "sell", input.boothId);
  if (input.method === "complimentary") assertOps(ctx, "comp_topup");
  const account = await saleAccount(ctx, input);
  return withOpsRequest(ctx, input.idempotencyKey, "sell_addon", async () => {
    const booth = await stall(ctx, input.boothId);
    const listingId = ctx.listing.id;
    const today = todaySession(await repo.listings.sessions([listingId]), now, ctx.festival.dayEndsMins);
    if (!today) throw opsError("not_valid_today", "The event isn't on today, so nothing can be sold here");
    const ticket = (await repo.listings.ticketTypes([listingId])).find((t) => t.kind === "addon" && (t.itemKey ?? t.id) === booth.itemKey && t.sessionId === today.id);
    if (!ticket) throw opsError("wrong_booth", `${booth.name} has nothing on sale for ${today.label}. Send the guest to the box office.`);
    const sale = await counterSale(ctx, { boothId: booth.id, bookingId: input.bookingId ?? null, customer: input.bookingId ? undefined : input.customer, lines: [{ ticketTypeId: ticket.id, qty: input.qty }], method: input.method, cashPart: input.cashPart, expectedTotal: input.expectedTotal, version: input.version, idempotencyKey: input.idempotencyKey }, account, now, { atStall: true });
    // Use what was just sold: the new booking's own units, so nothing else the guest holds is touched.
    let left = input.qty;
    for (const e of (await repo.festival.entitlements.byBooking(sale.bookingId)).filter((x) => x.kind === "addon" && x.itemKey === booth.itemKey)) {
      const n = Math.min(e.qty - e.used, left);
      if (n <= 0) continue;
      if (!(await repo.festival.entitlements.consume(e.id, n))) throw new ServiceError(409, "conflict", "That sale couldn't be used. Try again.");
      await repo.festival.redemptions.insert({ id: newId("rd"), entitlementId: e.id, bookingId: e.bookingId, listingId, kind: "use", qty: n, boothId: booth.id, operatorId: ctx.user.id, cardId: null, day: sessionDay(today), requestId: input.idempotencyKey, createdAt: now.toISOString() });
      left -= n;
    }
    if (left > 0) throw new ServiceError(409, "conflict", "That sale couldn't be used. Try again.");
    const view = await guestView(ctx, { bookingId: sale.bookingId }, now);
    return { sale: { code: sale.code, total: sale.total, method: input.method, ...(input.method === "split" ? { cashPart: input.cashPart } : {}) }, taken: { qty: input.qty, label: booth.name }, guest: await guestAt(ctx, booth, view ?? sale.booking, now) };
  });
}
