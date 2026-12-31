import "server-only";
import { z } from "zod";
import {
  BoothInputSchema, DEFAULT_FESTIVAL, EventStaffInputSchema, entryOnCard, ItemKeySchema, OPS_PERMISSIONS, OpsPermissionSchema,
  type Booth, type BoothItem, type EventStaff, type FestivalConfig, type FestivalPassInput, type FestivalSetup, type FestivalSetupInput,
  type Listing, type OpsPermission, type Session, type TicketType,
} from "@/contracts";
import { newId } from "@/lib/crypto";
import { tagKey } from "@/lib/discounts/engine";
import { needsKycToSell } from "@/lib/kyc";
import { tidyVendor } from "@/lib/festival/vendor";
import { repo } from "@/repositories";
import { ServiceError, badRequest, conflict, forbidden, notFound } from "../errors";
import { assertOperate, inScope, type HostContext } from "../host";
import { assertCan } from "../host-permissions";
import { bumpOpsVersion, fillFestival, sessionDay } from "./config";

/**
 * Host setup for a multi-day event ("Event tools"): per-day entry and add-on prices, season-pass
 * tiers, the tap-card wallet, booths with their menus, and event staff.
 *
 * Rules that hold for every function here:
 * - Who: the host's owner, or a team member whose scope covers the listing (`assertSetupAccess`).
 * - Every change runs in ONE transaction that also bumps `listing.opsVersion` (so staff devices
 *   re-price within seconds) and writes an `ops_events` row (`setup.*`) with a small before/after.
 * - Ticket ids are stable: a day's price cell, and a pass tier, keep their `ticket_types` row for
 *   life. A row with any sale is never removed.
 *
 * Converting an ordinary listing: its existing `standard` tickets are left exactly as they are.
 * While `festival.enabled` is on they are simply not sold, because the festival cart
 * (`priceFestivalCart`, rule 1) only accepts `entry` / `addon` / `pass` tickets. Switching Event
 * tools off brings the plain ticket flow back with those tickets untouched; NOTE the plain flow
 * (`buildTicketLines`) does not filter by `kind`, so until it does, a switched-off listing would
 * also offer its entry / add-on / pass rows as ordinary tickets.
 */

/** Bookings whose tickets count as sold (paid / free-confirmed, including already admitted). */
const SOLD: string[] = ["confirmed", "checked_in"];
const UNLIMITED = 9999;
/** Every tier of the season pass shares this item key; no entry / add-on item may use it. */
export const PASS_ITEM_KEY = "season-pass";
/** Festival rows sort after any plain tickets the listing still has. */
const SORT_BASE = 1000;

export const BoothPatchSchema = BoothInputSchema.partial();
export const BoothItemPatchSchema = z.object({ name: z.string().trim().min(1).max(60), price: z.number().min(0).max(100_000), active: z.boolean() }).partial();
/** A staff member's phone is who they are: to change it, remove them and add the new number. */
export const EventStaffPatchSchema = z.object({
  name: z.string().trim().max(80),
  boothIds: z.array(z.string().max(60)).max(50).nullable(),
  permissions: z.array(OpsPermissionSchema).max(OPS_PERMISSIONS.length),
}).partial();
export type BoothInput = z.infer<typeof BoothInputSchema>;
export type BoothPatch = z.infer<typeof BoothPatchSchema>;
export type BoothItemInput = { name: string; price: number; active?: boolean };
export type BoothItemPatch = z.infer<typeof BoothItemPatchSchema>;
export type EventStaffInput = z.infer<typeof EventStaffInputSchema>;
export type EventStaffPatch = z.infer<typeof EventStaffPatchSchema>;

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

/**
 * The listing, if this person may set it up: it is their host's, and they are the owner or a member
 * with it in scope (the rule the listing editor uses). 404 when it isn't the host's, 403 out of scope.
 */
export async function assertSetupAccess(ctx: HostContext, listingId: string): Promise<Listing> {
  const listing = await repo.listings.byId(listingId);
  if (!listing || listing.hostId !== ctx.host.id) throw notFound("Listing not found");
  if (!inScope(ctx, listingId)) throw forbidden("You don't have access to this event");
  assertOperate(ctx);
  assertCan(ctx, "event_setup");
  return listing;
}

const byStart = (sessions: Session[]) => [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
/** Passes grouped by product, groups in the order each first appears, tiers keeping their order inside a group. */
function byGroup<T>(rows: T[], groupOf: (row: T) => string): T[] {
  const first = new Map<string, number>();
  rows.forEach((r, i) => { if (!first.has(groupOf(r))) first.set(groupOf(r), i); });
  return rows.map((r, i) => ({ r, i })).sort((a, b) => first.get(groupOf(a.r))! - first.get(groupOf(b.r))! || a.i - b.i).map((x) => x.r);
}
const isFestivalTicket = (t: TicketType) => t.kind === "entry" || t.kind === "addon" || t.kind === "pass";

/** Units sold per ticket type: the externally-sold count on the row plus confirmed / checked-in bookings. */
async function soldByTicket(listingId: string, tickets: TicketType[]): Promise<Map<string, number>> {
  const sold = new Map(tickets.map((t) => [t.id, t.sold ?? 0]));
  for (const b of await repo.bookings.listForTargets([listingId], [])) {
    if (!SOLD.includes(b.status)) continue;
    for (const it of b.items) if (it.ticketTypeId && sold.has(it.ticketTypeId)) sold.set(it.ticketTypeId, sold.get(it.ticketTypeId)! + it.qty);
  }
  return sold;
}

async function audit(ctx: HostContext, listingId: string, kind: string, data: Record<string, unknown>, boothId: string | null = null) {
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId, kind, boothId, operatorId: ctx.user.id, cardId: null, bookingId: null, data, createdAt: new Date().toISOString() });
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/**
 * A day of an item can carry its own title (the film showing that day: "Movie Night: Inception"). The ticket's name
 * is the item's name with the title after a colon, so buyers, staff and reports see which one it is; the item's own
 * name is that without the title.
 */
const SEP = ": ";
const baseName = (t: Pick<TicketType, "name" | "dayTitle">) => (t.dayTitle && t.name.endsWith(`${SEP}${t.dayTitle}`) ? t.name.slice(0, -(SEP.length + t.dayTitle.length)) : t.name);
const dayName = (name: string, title: string | null | undefined) => (title ? `${name}${SEP}${title}` : name);

async function buildSetup(listing: Listing): Promise<FestivalSetup> {
  const id = listing.id;
  const [sessions, tickets, booths, boothItems, staff, opsVersion] = await Promise.all([
    repo.listings.sessions([id]),
    repo.listings.ticketTypes([id]),
    repo.festival.booths.listByListing(id),
    repo.festival.boothItems.listByListing(id),
    repo.festival.staff.byListing(id),
    repo.listings.opsVersion(id),
  ]);
  const sold = await soldByTicket(id, tickets);
  const days = byStart(sessions);
  const dayIndex = new Map(days.map((s, i) => [s.id, i]));

  const items: FestivalSetup["items"] = [];
  for (const t of tickets) {
    if ((t.kind !== "entry" && t.kind !== "addon") || !t.itemKey || !t.sessionId || !dayIndex.has(t.sessionId)) continue;
    let item = items.find((x) => x.itemKey === t.itemKey);
    if (!item) {
      item = { itemKey: t.itemKey, name: baseName(t), description: t.description, kind: t.kind, channel: t.channel, featured: !!t.featured, section: t.section ?? "", days: [], sold: {} };
      items.push(item);
    }
    if (item.days.some((d) => d.sessionId === t.sessionId)) continue;
    item.days.push({ sessionId: t.sessionId, price: t.price, counterPrice: t.counterPrice, qty: t.qty, perOrderMax: t.perOrderMax, ...(t.dayTitle ? { title: t.dayTitle } : {}) });
    item.sold[t.sessionId] = sold.get(t.id) ?? 0;
  }
  for (const item of items) item.days.sort((a, b) => dayIndex.get(a.sessionId)! - dayIndex.get(b.sessionId)!);
  // Entry first, then add-ons; otherwise the order they were created in.
  items.sort((a, b) => Number(a.kind !== "entry") - Number(b.kind !== "entry"));

  // By product (group, in the order each first appears), then tier order inside it: what the screen shows and sends back.
  const passes: FestivalSetup["passes"] = byGroup(tickets.filter((t) => t.kind === "pass"), (t) => t.itemKey ?? PASS_ITEM_KEY)
    .map((t) => ({
      id: t.id, group: t.itemKey ?? PASS_ITEM_KEY, name: t.name, description: t.description, price: t.price, counterPrice: t.counterPrice, qty: t.qty, perOrderMax: t.perOrderMax, channel: t.channel,
      includes: t.includes ?? { entryAllDays: true, credits: [] },
      featured: !!t.featured,
      section: t.section ?? "",
      sold: sold.get(t.id) ?? 0,
    }));

  const f = listing.festival;
  const config: FestivalConfig = f ? fillFestival(f) : DEFAULT_FESTIVAL;
  return {
    listing: { id, title: listing.title, opsVersion },
    config,
    sessions: days.map((s) => ({ id: s.id, label: s.label, startsAt: s.startsAt, endsAt: s.endsAt, day: sessionDay(s) })),
    items,
    passes,
    booths: booths.map((b) => ({ ...b, items: boothItems.filter((i) => i.boothId === b.id) })),
    // People who were removed keep their row (so re-adding the number restores it) but aren't listed.
    staff: staff.filter((s) => s.status === "active"),
  };
}

/** Everything the Event tools screens show for one listing. */
export async function getFestivalSetup(ctx: HostContext, listingId: string): Promise<FestivalSetup> {
  return buildSetup(await assertSetupAccess(ctx, listingId));
}

const fresh = async (listingId: string) => buildSetup((await repo.listings.byId(listingId))!);

// ---------------------------------------------------------------------------
// Prices, passes, wallet, on / off
// ---------------------------------------------------------------------------

type Priced = Pick<TicketType, "name" | "description" | "price" | "counterPrice" | "qty" | "perOrderMax" | "channel" | "kind" | "itemKey" | "sessionId" | "includes" | "isPass"> & { featured: boolean; section: string | null; dayTitle: string | null };
const pricedOf = (t: TicketType): Priced => ({
  name: t.name, description: t.description, price: t.price, counterPrice: t.counterPrice, qty: t.qty, perOrderMax: t.perOrderMax, channel: t.channel,
  kind: t.kind, itemKey: t.itemKey, sessionId: t.sessionId, includes: t.includes, isPass: t.isPass, featured: !!t.featured, section: t.section ?? null, dayTitle: t.dayTitle ?? null,
});
/** The fields worth showing in the audit trail. */
const brief = (p: Priced) => ({ name: p.name, price: p.price, counterPrice: p.counterPrice, qty: p.qty, channel: p.channel, ...(p.kind === "pass" ? { group: p.itemKey } : {}), ...(p.includes ? { includes: p.includes } : {}), ...(p.featured ? { featured: true } : {}), ...(p.section ? { section: p.section } : {}), ...(p.dayTitle ? { dayTitle: p.dayTitle } : {}) });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Save the Event tools setup in one go: on / off, wallet settings, the price grid and the pass tiers.
 *
 * Ticket rows are reconciled, not replaced: a cell is matched by (item, day) and a pass by its id,
 * then updated in place, so sold tickets keep pointing at the same row. A cell, item or pass left
 * out of `input` is removed only if it never sold (and nobody is mid-checkout with it).
 */
export async function saveFestivalSetup(ctx: HostContext, listingId: string, input: FestivalSetupInput): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const listing = (await repo.listings.byId(listingId))!;
    const [sessionsRaw, tickets, active] = await Promise.all([repo.listings.sessions([listingId]), repo.listings.ticketTypes([listingId]), repo.bookings.activeQuantities([listingId])]);
    const sessions = byStart(sessionsRaw);
    if (sessions.length < 1) throw badRequest("Add the event's dates in the listing editor first. Event tools work from those days.", "no_sessions");
    const dayLabel = (sessionId: string | null) => sessions.find((s) => s.id === sessionId)?.label ?? "";
    const labelOf = (p: { name: string; sessionId: string | null }) => (p.sessionId ? `${p.name} · ${dayLabel(p.sessionId)}` : p.name);

    // --- validate the request -------------------------------------------------
    const keys = new Set<string>();
    for (const item of input.items) {
      if (item.itemKey === PASS_ITEM_KEY) throw badRequest(`“${item.name}” can't use that id. It is kept for the season pass.`);
      if (keys.has(item.itemKey)) throw badRequest(`“${item.name}” is listed twice`);
      keys.add(item.itemKey);
      const seen = new Set<string>();
      for (const d of item.days) {
        if (!sessions.some((s) => s.id === d.sessionId)) throw badRequest(`“${item.name}” has a price for a day that isn't part of this event`);
        if (seen.has(d.sessionId)) throw badRequest(`“${item.name}” has two prices for ${dayLabel(d.sessionId)}`);
        seen.add(d.sessionId);
      }
    }
    const addons = input.items.filter((i) => i.kind === "addon");
    const passes: FestivalPassInput[] = input.passes.map((p) => ({
      ...p,
      includes: {
        entryAllDays: p.includes.entryAllDays,
        credits: p.includes.credits.map((c) => {
          const addon = addons.find((a) => a.itemKey === c.itemKey);
          if (!addon) throw badRequest(`“${p.name}” includes an add-on that isn't in this event's list`);
          // The label is the add-on's own name, whatever the screen sent.
          return { itemKey: c.itemKey, label: addon.name, qty: c.qty };
        }),
        // Member tags that come with the pass, as keys ("VIP " and "vip" are one tag).
        ...(p.includes.tags?.length ? { tags: [...new Set(p.includes.tags.map(tagKey).filter((t) => t.length >= 2))] } : {}),
      },
    }));
    for (const p of passes) if (new Set(p.includes.credits.map((c) => c.itemKey)).size !== p.includes.credits.length) throw badRequest(`“${p.name}” lists the same add-on twice`);
    // Which product each pass is a tier of. An existing pass keeps its group for life; a new one names it
    // (the screen always does) or joins the event's season pass.
    const oldPasses = tickets.filter((t) => t.kind === "pass");
    const defaultGroup = oldPasses.find((t) => t.itemKey === PASS_ITEM_KEY)?.itemKey ?? oldPasses[0]?.itemKey ?? PASS_ITEM_KEY;
    const groupOf = (p: FestivalPassInput) => (p.id ? oldPasses.find((t) => t.id === p.id)?.itemKey : undefined) ?? p.group ?? defaultGroup;
    for (const p of passes) if (keys.has(groupOf(p))) throw badRequest(`“${p.name}” can't use the id “${groupOf(p)}”: an entry or add-on already has it. Give the pass another name.`);
    const w = input.wallet;
    if (w.minTopup > w.maxTopup) throw badRequest("The smallest top-up can't be more than the largest top-up");
    if (w.maxTopup > w.maxBalance) throw badRequest("The largest top-up can't be more than the most a card can hold");
    const before = listing.festival ? fillFestival(listing.festival) : DEFAULT_FESTIVAL;
    // Settings the form didn't send (an older screen) keep what is stored.
    const after = { enabled: input.enabled, wallet: input.wallet, entryMode: input.entryMode ?? before.entryMode, walletPage: input.walletPage ?? before.walletPage, dayEndsMins: input.dayEndsMins ?? before.dayEndsMins };
    if (entryOnCard(after.entryMode) && !after.wallet.enabled)
      throw badRequest("Entry on the tap card needs tap cards. Switch tap cards on, or let people in by scanning the ticket QR.", "wallet_off");
    const paid = [...input.items.flatMap((i) => i.days), ...passes].some((x) => x.price > 0 || (x.counterPrice ?? 0) > 0);
    if (paid && needsKycToSell(ctx.host)) throw new ServiceError(403, "kyc_required", "You can sell paid tickets once your PAN and bank details are verified.");
    if (input.enabled) {
      const entryDays = new Set(input.items.filter((i) => i.kind === "entry").flatMap((i) => i.days.map((d) => d.sessionId)));
      if (entryDays.size === 0 && passes.length === 0) throw badRequest("Add an entry price for at least one day (or a season pass) before switching Event tools on");
      for (const a of addons)
        for (const d of a.days)
          if (!entryDays.has(d.sessionId)) throw badRequest(`${dayLabel(d.sessionId)} has “${a.name}” but no entry ticket. Add an entry price for ${dayLabel(d.sessionId)}, or take the add-on off that day.`);
    }

    // --- work out what each ticket row should become ---------------------------
    const sold = await soldByTicket(listingId, tickets);
    const existing = tickets.filter(isFestivalTicket);
    const cellOf = (itemKey: string, sessionId: string) => existing.find((t) => t.kind !== "pass" && t.itemKey === itemKey && t.sessionId === sessionId);

    const wanted: { prev: TicketType | undefined; next: Priced }[] = [];
    const ordered = [...input.items.filter((i) => i.kind === "entry"), ...addons];
    for (const item of ordered) {
      const cells = [...item.days].sort((a, b) => sessions.findIndex((s) => s.id === a.sessionId) - sessions.findIndex((s) => s.id === b.sessionId));
      for (const d of cells)
        wanted.push({
          prev: cellOf(item.itemKey, d.sessionId),
          next: { name: dayName(item.name, d.title), description: item.description, price: d.price, counterPrice: d.counterPrice, qty: d.qty, perOrderMax: d.perOrderMax, channel: item.channel, kind: item.kind, itemKey: item.itemKey, sessionId: d.sessionId, includes: null, isPass: false, featured: !!item.featured, section: item.section || null, dayTitle: d.title || null },
        });
    }
    // Tiers of one product sit together (so `sort` runs through each group in turn), in the order sent.
    for (const p of byGroup(passes, groupOf)) {
      const prev = p.id ? existing.find((t) => t.id === p.id && t.kind === "pass") : undefined;
      if (p.id && !prev) throw badRequest(`“${p.name}” isn't one of this event's passes. Reload and try again.`);
      wanted.push({
        prev,
        next: { name: p.name, description: p.description, price: p.price, counterPrice: p.counterPrice, qty: p.qty, perOrderMax: p.perOrderMax, channel: p.channel, kind: "pass", itemKey: groupOf(p), sessionId: null, includes: p.includes, isPass: true, featured: !!p.featured, section: p.section || null, dayTitle: null },
      });
    }
    if (new Set(wanted.filter((x) => x.prev).map((x) => x.prev!.id)).size !== wanted.filter((x) => x.prev).length) throw badRequest("The same pass is listed twice");

    for (const { prev, next } of wanted) {
      if (!prev) continue;
      const n = sold.get(prev.id) ?? 0;
      if (n > 0 && prev.kind !== next.kind) throw conflict(`“${labelOf(prev)}” has already been sold, so it can't change between entry and add-on`, "has_sales");
      if (next.qty < UNLIMITED && next.qty < n && next.qty !== prev.qty) throw conflict(`“${labelOf(next)}” has ${n} sold, so its quantity can't go below ${n}`, "below_sold");
    }
    const kept = new Set(wanted.filter((x) => x.prev).map((x) => x.prev!.id));
    const removed = existing.filter((t) => !kept.has(t.id));
    for (const t of removed) {
      const n = sold.get(t.id) ?? 0;
      if (n > 0)
        throw conflict(`“${labelOf(t)}” has ${n} sold, so it can't be removed. To stop selling it, set its quantity to ${n} or change where it is sold.`, "has_sales");
      if ((active.byTicket.get(t.id) ?? 0) > 0) throw conflict(`Someone is buying “${labelOf(t)}” right now, so it can't be removed. Try again in a few minutes.`, "has_sales");
    }

    // --- write ------------------------------------------------------------------
    const priceLog = { changed: [] as unknown[], added: [] as unknown[], removed: [] as unknown[] };
    const passLog = { changed: [] as unknown[], added: [] as unknown[], removed: [] as unknown[], order: [] as string[] };
    const logFor = (kind: string) => (kind === "pass" ? passLog : priceLog);
    for (const t of removed) {
      await repo.listings.removeTicketType(t.id);
      logFor(t.kind).removed.push({ ticketTypeId: t.id, label: labelOf(t), before: brief(pricedOf(t)) });
    }
    const oldPassOrder = existing.filter((t) => t.kind === "pass").map((t) => t.id);
    for (const [i, { prev, next }] of wanted.entries()) {
      const sort = SORT_BASE + i;
      if (!prev) {
        const id = newId("t");
        await repo.listings.insertTicketType({ id, listingId, sold: 0, ...next }, sort);
        logFor(next.kind).added.push({ ticketTypeId: id, label: labelOf(next), after: brief(next) });
        if (next.kind === "pass") passLog.order.push(id);
        continue;
      }
      // Always written: it also (re)numbers `sort`, which is what orders the pass tiers.
      await repo.listings.updateTicketType(prev.id, { ...next, sort });
      if (!same(pricedOf(prev), next)) logFor(next.kind).changed.push({ ticketTypeId: prev.id, label: labelOf(next), before: brief(pricedOf(prev)), after: brief(next) });
      if (next.kind === "pass") passLog.order.push(prev.id);
    }

    await repo.listings.setFestival(listingId, after);

    if (before.enabled !== after.enabled) await audit(ctx, listingId, after.enabled ? "setup.enabled" : "setup.disabled", { before: { enabled: before.enabled }, after: { enabled: after.enabled } });
    if (!same(before.wallet, after.wallet)) await audit(ctx, listingId, "setup.wallet", { before: before.wallet, after: after.wallet });
    if (before.entryMode !== after.entryMode) await audit(ctx, listingId, "setup.entry", { before: { entryMode: before.entryMode }, after: { entryMode: after.entryMode } });
    if (!same(before.walletPage, after.walletPage)) await audit(ctx, listingId, "setup.wallet_page", { before: before.walletPage, after: after.walletPage });
    if (before.dayEndsMins !== after.dayEndsMins) await audit(ctx, listingId, "setup.day_ends", { before: { dayEndsMins: before.dayEndsMins }, after: { dayEndsMins: after.dayEndsMins } });
    if (priceLog.changed.length || priceLog.added.length || priceLog.removed.length) await audit(ctx, listingId, "setup.prices", priceLog);
    const reordered = !same(oldPassOrder.filter((id) => passLog.order.includes(id)), passLog.order.filter((id) => oldPassOrder.includes(id)));
    if (passLog.changed.length || passLog.added.length || passLog.removed.length || reordered) await audit(ctx, listingId, "setup.passes", { ...passLog, ...(reordered ? { orderBefore: oldPassOrder } : {}) });
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

// ---------------------------------------------------------------------------
// Booths and menus
// ---------------------------------------------------------------------------

async function boothOf(listingId: string, boothId: string): Promise<Booth> {
  const booth = await repo.festival.booths.byId(boothId);
  if (!booth || booth.listingId !== listingId) throw notFound("Booth not found");
  return booth;
}

/** Make a booth's fields agree with its type, and check an activity booth names one of the event's add-ons. */
async function checkedBooth(listingId: string, b: Pick<Booth, "name" | "type" | "itemKey" | "allowCustomAmount" | "active"> & Partial<Pick<Booth, "gstRate" | "gstInclusive" | "kotMode" | "kotCopies" | "receiptMode" | "creditsPerTap" | "buyWhenShort">> & { vendor?: Parameters<typeof tidyVendor>[0] }, checkItem = true) {
  // GST only applies where money is taken: food and drinks booths.
  const fnb = b.type === "fnb";
  const out = { ...b, itemKey: b.type === "activity" ? b.itemKey : null, allowCustomAmount: fnb ? b.allowCustomAmount : false, gstRate: fnb ? b.gstRate ?? 0 : 0, gstInclusive: fnb ? b.gstInclusive ?? true : true, vendor: fnb ? tidyVendor(b.vendor) : null, kotMode: fnb || b.type === "billing" ? b.kotMode ?? "off" : "off", kotCopies: fnb ? b.kotCopies ?? 1 : 1,
    // Receipts where money or tickets change hands; tap settings where a tap takes credits (gates and event stalls).
    receiptMode: b.type === "topup" || b.type === "desk" || b.type === "billing" ? b.receiptMode ?? "off" : "off",
    creditsPerTap: b.type === "gate" || b.type === "activity" ? b.creditsPerTap ?? 1 : 1,
    // A stall sells its own add-on on the tap unless told not to; a gate refuses unless told to sell.
    buyWhenShort: b.type === "activity" ? b.buyWhenShort ?? true : b.type === "gate" ? b.buyWhenShort ?? false : false,
  };
  if (out.type === "activity" && checkItem) {
    if (!out.itemKey || !ItemKeySchema.safeParse(out.itemKey).success) throw badRequest("Choose which add-on this booth takes");
    const tickets = await repo.listings.ticketTypes([listingId]);
    const known = tickets.some((t) => t.itemKey === out.itemKey && t.kind === "addon") || tickets.some((t) => t.kind === "pass" && t.includes?.credits.some((c) => c.itemKey === out.itemKey));
    if (!known) throw badRequest("That add-on isn't in this event's list. Save it under Days & prices first.");
  }
  return out;
}
const boothBrief = (b: Pick<Booth, "name" | "type" | "itemKey" | "allowCustomAmount" | "active" | "gstRate" | "gstInclusive" | "vendor" | "kotMode" | "kotCopies" | "receiptMode" | "creditsPerTap" | "buyWhenShort">) => ({ name: b.name, type: b.type, itemKey: b.itemKey, allowCustomAmount: b.allowCustomAmount, active: b.active, gstRate: b.gstRate, gstInclusive: b.gstInclusive, vendor: b.vendor, kotMode: b.kotMode, kotCopies: b.kotCopies, receiptMode: b.receiptMode, creditsPerTap: b.creditsPerTap, buyWhenShort: b.buyWhenShort });

export async function addBooth(ctx: HostContext, listingId: string, input: BoothInput): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const b = await checkedBooth(listingId, input);
    const all = await repo.festival.booths.listByListing(listingId);
    const booth = await repo.festival.booths.insert({ id: newId("bt"), listingId, ...b, sort: all.reduce((m, x) => Math.max(m, x.sort + 1), 0) });
    await audit(ctx, listingId, "setup.booth", { action: "added", after: boothBrief(booth) }, booth.id);
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

export async function updateBooth(ctx: HostContext, listingId: string, boothId: string, patch: BoothPatch): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const prev = await boothOf(listingId, boothId);
    // The add-on is only re-checked when it (or the type) is being set: a booth whose add-on has since
    // left the price list can still be renamed or switched off.
    const next = await checkedBooth(listingId, { ...boothBrief(prev), ...patch }, patch.type !== undefined || patch.itemKey !== undefined);
    await repo.festival.booths.update(boothId, next);
    await audit(ctx, listingId, "setup.booth", { action: "changed", before: boothBrief(prev), after: boothBrief(next) }, boothId);
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

/** Whether anything was ever charged, topped up, scanned or issued at this booth. */
async function boothHasHistory(listingId: string, boothId: string) {
  const [ledger, redemptions, cards] = await Promise.all([
    repo.festival.ledger.listByListing(listingId, { boothId, limit: 1 }),
    repo.festival.redemptions.listByListing(listingId, { boothId, limit: 1 }),
    repo.festival.cards.listByListing(listingId),
  ]);
  return ledger.length > 0 || redemptions.length > 0 || cards.some((c) => c.issuedBoothId === boothId);
}

/** Delete a booth that was never used (its menu goes with it). One with history can only be switched off. */
export async function removeBooth(ctx: HostContext, listingId: string, boothId: string): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const prev = await boothOf(listingId, boothId);
    if (await boothHasHistory(listingId, boothId)) throw conflict(`“${prev.name}” has sales or scans on record, so it can't be deleted. Switch it off instead: it disappears from staff devices and its history stays.`, "has_history");
    // Staff assigned only here lose the booth, not their access to the event.
    for (const s of await repo.festival.staff.byListing(listingId)) if (s.boothIds?.includes(boothId)) await repo.festival.staff.update(s.id, { boothIds: s.boothIds.filter((x) => x !== boothId) });
    await repo.festival.booths.remove(boothId);
    await audit(ctx, listingId, "setup.booth", { action: "removed", before: boothBrief(prev) }, boothId);
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

async function boothItemOf(listingId: string, boothId: string, itemId: string): Promise<BoothItem> {
  const item = await repo.festival.boothItems.byId(itemId);
  if (!item || item.boothId !== boothId || item.listingId !== listingId) throw notFound("Menu item not found");
  return item;
}
const itemBrief = (i: Pick<BoothItem, "name" | "price" | "active">) => ({ name: i.name, price: i.price, active: i.active });

export async function addBoothItem(ctx: HostContext, listingId: string, boothId: string, input: BoothItemInput): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const booth = await boothOf(listingId, boothId);
    if (booth.type !== "fnb") throw badRequest("Only food and drinks booths have a menu");
    const menu = await repo.festival.boothItems.listByBooth(boothId);
    const item = await repo.festival.boothItems.insert({ id: newId("bi"), boothId, listingId, name: input.name, price: input.price, active: input.active ?? true, sort: menu.reduce((m, x) => Math.max(m, x.sort + 1), 0) });
    await audit(ctx, listingId, "setup.menu", { action: "added", booth: booth.name, itemId: item.id, after: itemBrief(item) }, boothId);
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

export async function updateBoothItem(ctx: HostContext, listingId: string, boothId: string, itemId: string, patch: BoothItemPatch): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const booth = await boothOf(listingId, boothId);
    const prev = await boothItemOf(listingId, boothId, itemId);
    const next = { ...itemBrief(prev), ...patch };
    await repo.festival.boothItems.update(itemId, next);
    await audit(ctx, listingId, "setup.menu", { action: "changed", booth: booth.name, itemId, before: itemBrief(prev), after: next }, boothId);
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

/** Take an item off the menu for good. Past charges keep their own copy of its name and price. */
export async function removeBoothItem(ctx: HostContext, listingId: string, boothId: string, itemId: string): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const booth = await boothOf(listingId, boothId);
    const prev = await boothItemOf(listingId, boothId, itemId);
    await repo.festival.boothItems.remove(itemId);
    await audit(ctx, listingId, "setup.menu", { action: "removed", booth: booth.name, itemId, before: itemBrief(prev) }, boothId);
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

// ---------------------------------------------------------------------------
// Event staff
// ---------------------------------------------------------------------------

async function checkedBoothIds(listingId: string, boothIds: string[] | null): Promise<string[] | null> {
  if (boothIds === null) return null;
  const booths = await repo.festival.booths.listByListing(listingId);
  const ids = [...new Set(boothIds)];
  if (ids.some((id) => !booths.some((b) => b.id === id))) throw badRequest("One of those booths isn't part of this event");
  return ids;
}
const cleanPermissions = (p: OpsPermission[]) => OPS_PERMISSIONS.filter((x) => p.includes(x));
const staffBrief = (s: Pick<EventStaff, "phone" | "name" | "boothIds" | "permissions" | "status">) => ({ phone: s.phone, name: s.name, boothIds: s.boothIds, permissions: s.permissions, status: s.status });

async function staffOf(listingId: string, staffId: string): Promise<EventStaff> {
  const s = await repo.festival.staff.byId(staffId);
  if (!s || s.listingId !== listingId) throw notFound("Staff member not found");
  return s;
}

/**
 * Add someone to the event's staff by phone. One row per phone per event: adding a number that was
 * removed earlier (or is already there) updates that row and makes it active again.
 */
export async function addStaff(ctx: HostContext, listingId: string, input: EventStaffInput): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const boothIds = await checkedBoothIds(listingId, input.boothIds);
    const permissions = cleanPermissions(input.permissions);
    const prev = await repo.festival.staff.byListingPhone(listingId, input.phone);
    if (prev) {
      const next = (await repo.festival.staff.update(prev.id, { name: input.name || prev.name, boothIds, permissions, status: "active" }))!;
      await audit(ctx, listingId, "setup.staff", { action: prev.status === "removed" ? "added_back" : "changed", staffId: prev.id, before: staffBrief(prev), after: staffBrief(next) });
    } else {
      const account = await repo.users.byPhone(input.phone);
      const s = await repo.festival.staff.insert({ id: newId("es"), listingId, phone: input.phone, userId: null, name: input.name || account?.name || null, boothIds, permissions, status: "active", createdAt: new Date().toISOString() });
      await audit(ctx, listingId, "setup.staff", { action: "added", staffId: s.id, after: staffBrief(s) });
    }
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

export async function updateStaff(ctx: HostContext, listingId: string, staffId: string, patch: EventStaffPatch): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const prev = await staffOf(listingId, staffId);
    if (prev.status !== "active") throw notFound("Staff member not found");
    const next = (await repo.festival.staff.update(staffId, {
      ...(patch.name !== undefined ? { name: patch.name || null } : {}),
      ...(patch.boothIds !== undefined ? { boothIds: await checkedBoothIds(listingId, patch.boothIds) } : {}),
      ...(patch.permissions !== undefined ? { permissions: cleanPermissions(patch.permissions) } : {}),
    }))!;
    await audit(ctx, listingId, "setup.staff", { action: "changed", staffId, before: staffBrief(prev), after: staffBrief(next) });
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}

/** Take someone off the event. Their row stays (status `removed`) so what they did keeps a name; they lose access at once. */
export async function removeStaff(ctx: HostContext, listingId: string, staffId: string): Promise<FestivalSetup> {
  await assertSetupAccess(ctx, listingId);
  await repo.transaction(async () => {
    const prev = await staffOf(listingId, staffId);
    if (prev.status !== "removed") {
      await repo.festival.staff.update(staffId, { status: "removed" });
      await audit(ctx, listingId, "setup.staff", { action: "removed", staffId, before: staffBrief(prev) });
    }
    await bumpOpsVersion(listingId);
  });
  return fresh(listingId);
}
