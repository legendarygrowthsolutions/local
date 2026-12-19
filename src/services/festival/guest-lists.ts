import "server-only";
import type { z } from "zod";
import {
  readGuestLines,
  type Booking,
  type BookingItem,
  type GuestListAddResult,
  type GuestListAddSchema,
  type GuestListInput,
  type GuestListPerks,
  type GuestListsSetup,
  type GuestListView,
  type User,
} from "@/contracts";
import { newId, randomCode } from "@/lib/crypto";
import { DISCOUNT_NAME_MAX, tagKey, tagLabel, type DiscountRule, type DiscountTarget } from "@/lib/discounts/engine";
import { repo } from "@/repositories";
import type { GuestList, GuestListMember } from "@/repositories/types";
import { grantEntitlements } from "../bookings";
import { badRequest, conflict, notFound } from "../errors";
import { cancelByHost } from "../host-ops";
import type { HostContext } from "../host";
import { bumpOpsVersion } from "./config";
import { assertSetupAccess } from "./setup";

/**
 * Guest lists (see contracts/guest-list): named lists of people for one event, each with its own perks.
 *
 * - Adding a person gives them the list's member tag (granted as `gl:<listId>`, so removing them takes back only what
 *   the list gave) and, when the list gives free entry or add-ons, one complimentary booking holding them. That booking
 *   is an ordinary confirmed booking: the gate, the box office and the stalls find it by their number or its QR.
 * - The list's discounts are discount rules for its tag on this event, kept in step with the list.
 * - Changing a list's entry or add-ons applies to people added after; its discounts apply to everyone on it at once.
 */

const grantOf = (listId: string) => `gl:${listId}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

const listingOf = async (ctx: HostContext, listingId: string) => {
  const listing = await assertSetupAccess(ctx, listingId);
  return listing;
};

async function catalog(listingId: string) {
  const [sessionsRaw, tickets] = await Promise.all([repo.listings.sessions([listingId]), repo.listings.ticketTypes([listingId])]);
  const sessions = [...sessionsRaw].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { sessions, tickets };
}

/** Check a list's perks against the event as it is now, and tidy them (days in order, no repeats). */
async function checkedPerks(listingId: string, perks: GuestListPerks): Promise<GuestListPerks> {
  const { sessions, tickets } = await catalog(listingId);
  const dayOrder = (id: string) => sessions.findIndex((s) => s.id === id);
  const entryDays = [...new Set(perks.entryDays)];
  for (const d of entryDays) {
    if (dayOrder(d) < 0) throw badRequest("One of the entry days isn't a day of this event. Reload and try again.");
    if (!tickets.some((t) => t.kind === "entry" && t.sessionId === d)) throw badRequest(`${sessions[dayOrder(d)].label} has no entry ticket to give. Add an entry price for it under Days & prices first.`);
  }
  const seen = new Set<string>();
  const credits = perks.credits.map((c) => {
    const key = `${c.itemKey}@${c.sessionId}`;
    if (seen.has(key)) throw badRequest("The same add-on and day is listed twice");
    seen.add(key);
    if (!tickets.some((t) => t.kind === "addon" && t.itemKey === c.itemKey && t.sessionId === c.sessionId)) throw badRequest("One of the add-ons isn't on sale that day. Check Days & prices.");
    return c;
  });
  entryDays.sort((a, b) => dayOrder(a) - dayOrder(b));
  credits.sort((a, b) => dayOrder(a.sessionId) - dayOrder(b.sessionId));
  return { ...perks, entryDays, credits };
}

/** Make the list's discount rules match its perks: insert, change or remove the one rule per target. */
async function syncRules(ctx: HostContext, list: GuestList, now: Date): Promise<GuestList> {
  const sync = async (target: DiscountTarget, ruleId: string | null, want: GuestListPerks["ticketDiscount"]): Promise<string | null> => {
    const prev = ruleId ? await repo.discounts.rules.byId(ruleId) : null;
    if (!want) {
      if (prev) await repo.discounts.rules.remove(prev.id);
      return null;
    }
    const rule: DiscountRule = {
      id: prev?.id ?? newId("dr"),
      hostId: list.hostId,
      listingId: list.listingId,
      name: `${list.name} guest list${target === "stall" ? " · food" : ""}`.slice(0, DISCOUNT_NAME_MAX),
      active: list.active,
      target,
      boothIds: null,
      kind: want.kind,
      value: want.value,
      maxDiscount: want.kind === "pct" ? want.maxDiscount : null,
      audience: "tag",
      tag: list.tag,
      createdAt: prev?.createdAt ?? now.toISOString(),
    };
    if (prev) await repo.discounts.rules.update(rule, now.toISOString());
    else await repo.discounts.rules.insert(rule, ctx.user.id);
    return rule.id;
  };
  const ticketRuleId = await sync("tickets", list.ticketRuleId, list.perks.ticketDiscount);
  const stallRuleId = await sync("stall", list.stallRuleId, list.perks.stallDiscount);
  return { ...list, ticketRuleId, stallRuleId };
}

async function audit(ctx: HostContext, listingId: string, kind: string, data: Record<string, unknown>) {
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId, kind, boothId: null, operatorId: ctx.user.id, cardId: null, bookingId: null, data, createdAt: new Date().toISOString() });
}

async function buildView(listingId: string): Promise<GuestListsSetup> {
  const [{ sessions, tickets }, lists, members, booths] = await Promise.all([
    catalog(listingId),
    repo.guestLists.byListing(listingId),
    repo.guestLists.members.byListing(listingId),
    repo.festival.booths.listByListing(listingId),
  ]);
  const usage = new Map<string, { used: number; total: number }>();
  const codes = new Map<string, string>();
  for (const m of members) {
    if (m.removedAt || !m.bookingId) continue;
    const [b, ents] = await Promise.all([repo.bookings.byId(m.bookingId), repo.festival.entitlements.byBooking(m.bookingId)]);
    if (b) codes.set(m.id, b.code);
    usage.set(m.id, { used: ents.reduce((s, e) => s + e.used, 0), total: ents.reduce((s, e) => s + e.qty, 0) });
  }
  const view: GuestListView[] = lists.map((l) => ({
    id: l.id,
    name: l.name,
    tagLabel: tagLabel(l.tag),
    active: l.active,
    perks: l.perks,
    members: members
      .filter((m) => m.listId === l.id && !m.removedAt)
      .map((m) => ({ id: m.id, phone: m.phone, name: m.name, bookingCode: codes.get(m.id) ?? null, used: usage.get(m.id)?.used ?? 0, total: usage.get(m.id)?.total ?? 0, addedAt: m.createdAt })),
  }));
  const label = (id: string) => sessions.find((s) => s.id === id)?.label ?? "";
  const addons: GuestListsSetup["addons"] = [];
  for (const t of tickets) {
    if (t.kind !== "addon" || !t.itemKey || !t.sessionId || !sessions.some((s) => s.id === t.sessionId)) continue;
    let a = addons.find((x) => x.itemKey === t.itemKey);
    if (!a) addons.push((a = { itemKey: t.itemKey, name: t.dayTitle && t.name.endsWith(`: ${t.dayTitle}`) ? t.name.slice(0, -(t.dayTitle.length + 2)) : t.name, days: [] }));
    a.days.push({ sessionId: t.sessionId, label: t.dayTitle ? `${label(t.sessionId)} · ${t.dayTitle}` : label(t.sessionId) });
  }
  for (const a of addons) a.days.sort((x, y) => sessions.findIndex((s) => s.id === x.sessionId) - sessions.findIndex((s) => s.id === y.sessionId));
  return {
    lists: view,
    days: sessions.filter((s) => tickets.some((t) => t.kind === "entry" && t.sessionId === s.id)).map((s) => ({ id: s.id, label: s.label })),
    addons,
    hasStalls: booths.some((b) => b.type === "fnb" || b.type === "billing"),
  };
}

export async function getGuestLists(ctx: HostContext, listingId: string): Promise<GuestListsSetup> {
  await listingOf(ctx, listingId);
  return buildView(listingId);
}

async function listOf(listingId: string, listId: string): Promise<GuestList> {
  const l = await repo.guestLists.byId(listId);
  if (!l || l.listingId !== listingId) throw notFound("Guest list not found");
  return l;
}

export async function createGuestList(ctx: HostContext, listingId: string, input: GuestListInput, now = new Date()): Promise<GuestListsSetup> {
  const listing = await listingOf(ctx, listingId);
  await repo.transaction(async () => {
    const tag = tagKey(input.name);
    const lists = await repo.guestLists.byListing(listingId);
    if (lists.some((l) => l.tag === tag)) throw conflict(`This event already has a list called “${input.name}”`, "duplicate");
    const perks = await checkedPerks(listingId, input.perks);
    let list: GuestList = {
      id: newId("gl"), listingId, hostId: listing.hostId, name: input.name, tag, perks, ticketRuleId: null, stallRuleId: null,
      active: input.active, sort: lists.reduce((m, l) => Math.max(m, l.sort + 1), 0), createdBy: ctx.user.id, createdAt: now.toISOString(),
    };
    list = await syncRules(ctx, list, now);
    await repo.guestLists.insert(list);
    await audit(ctx, listingId, "guest_list.created", { listId: list.id, name: list.name, perks, summary: `Guest list created: ${list.name}` });
    await bumpOpsVersion(listingId);
  });
  return buildView(listingId);
}

/** Rename, switch on or off, or change the perks. The tag stays what it was, so the people on the list keep it. */
export async function updateGuestList(ctx: HostContext, listingId: string, listId: string, input: GuestListInput, now = new Date()): Promise<GuestListsSetup> {
  await listingOf(ctx, listingId);
  await repo.transaction(async () => {
    const prev = await listOf(listingId, listId);
    const perks = await checkedPerks(listingId, input.perks);
    const next = await syncRules(ctx, { ...prev, name: input.name, active: input.active, perks }, now);
    await repo.guestLists.update(next);
    await audit(ctx, listingId, "guest_list.changed", { listId, before: { name: prev.name, active: prev.active, perks: prev.perks }, after: { name: next.name, active: next.active, perks }, summary: `Guest list changed: ${next.name}${prev.active !== next.active ? (next.active ? " (switched on)" : " (switched off)") : ""}` });
    await bumpOpsVersion(listingId);
  });
  return buildView(listingId);
}

/** The complimentary booking that holds what a list gives one person, or null when it gives no entry or add-ons. */
async function compBooking(ctx: HostContext, list: GuestList, person: { phone: string; name: string | null }, user: User, now: Date): Promise<Booking | null> {
  const { sessions, tickets } = await catalog(list.listingId);
  const items: BookingItem[] = [];
  const line = (ticketTypeId: string, sessionId: string, label: string, qty: number) => {
    const s = sessions.find((x) => x.id === sessionId)!;
    items.push({ ticketTypeId, sessionId, resourceId: null, startsAt: s.startsAt, endsAt: s.endsAt, label: `${label} · ${s.label}`, qty, unitPrice: 0 });
  };
  for (const d of list.perks.entryDays) {
    const t = tickets.find((x) => x.kind === "entry" && x.sessionId === d);
    if (t && sessions.some((s) => s.id === d)) line(t.id, d, t.name, 1);
  }
  for (const c of list.perks.credits) {
    const t = tickets.find((x) => x.kind === "addon" && x.itemKey === c.itemKey && x.sessionId === c.sessionId);
    if (t && sessions.some((s) => s.id === c.sessionId)) line(t.id, c.sessionId, t.name, c.qty);
  }
  if (!items.length) return null;
  const listing = (await repo.listings.byId(list.listingId))!;
  const code = "LCL" + randomCode(6);
  const zero = { subtotal: 0, discount: 0, convenienceFee: 0, gstOnFee: 0, total: r2(0) };
  const booking = await repo.bookings.insert({
    id: "bk_" + code, code, userId: user.id, kind: "listing", listingId: listing.id, venueId: null, cityId: listing.cityId, title: listing.title,
    venueName: listing.venueName ?? "Venue to be shared", status: "confirmed", items, price: zero, couponCode: null,
    attendee: { name: person.name || user.name || "Guest", phone: person.phone, answers: {} },
    startsAt: items.map((i) => i.startsAt!).sort()[0], endsAt: items.map((i) => i.endsAt!).sort().at(-1)!,
    holdExpiresAt: null, createdAt: now.toISOString(), paymentRef: null, source: "host", paymentMethod: "complimentary", amountDue: 0,
    notes: `Guest list: ${list.name}`, createdBy: ctx.user.id,
  });
  await repo.bookingEvents.insert({ id: newId("be"), bookingId: booking.id, kind: "created", actorUserId: ctx.user.id, actorRole: "host", data: { source: "host", channel: "guest_list", listId: list.id, paymentMethod: "complimentary", price: 0 }, createdAt: now.toISOString() });
  return booking;
}

/** The person's account by number, made if needed so what the list gives shows up when they log in. */
async function accountFor(ctx: HostContext, phone: string, name: string | null): Promise<User> {
  const found = await repo.users.byPhone(phone);
  if (found) return found;
  try {
    return await repo.users.insert({ id: newId("u"), phone, name: name ?? "", gender: null, dob: null, cityId: ctx.host.cityId, interests: [], role: "user", saved: [], following: [], createdAt: new Date().toISOString() });
  } catch (e) {
    const raced = await repo.users.byPhone(phone);
    if (raced) return raced;
    throw e;
  }
}

/** Add people to a list from pasted lines ("98765 43210, Asha"). Someone already on it is skipped; someone removed earlier is put back. */
export async function addGuests(ctx: HostContext, listingId: string, listId: string, input: z.infer<typeof GuestListAddSchema>, now = new Date()): Promise<GuestListAddResult> {
  await listingOf(ctx, listingId);
  const { people, bad } = readGuestLines(input.people);
  if (!people.length) throw badRequest(bad.length ? `No mobile number in: ${bad.slice(0, 3).join("; ")}` : "Enter at least one mobile number");
  if (people.length > 500) throw badRequest("Add up to 500 people at a time");
  const list = await listOf(listingId, listId);
  const rows = await repo.guestLists.members.byList(listId);
  const accounts = new Map<string, User>();
  // Accounts first, outside the transaction: an account existing is harmless (see sales.ts counterAccount).
  for (const p of people) if (!rows.some((r) => r.phone === p.phone && !r.removedAt)) accounts.set(p.phone, await accountFor(ctx, p.phone, p.name));
  let added = 0;
  let already = 0;
  const bookings: string[] = [];
  await repo.transaction(async () => {
    for (const p of people) {
      const row = rows.find((r) => r.phone === p.phone);
      if (row && !row.removedAt) {
        already++;
        if (p.name && p.name !== row.name) await repo.guestLists.members.update(row.id, { name: p.name });
        continue;
      }
      const user = accounts.get(p.phone)!;
      const booking = await compBooking(ctx, list, p, user, now);
      if (booking) bookings.push(booking.id);
      await repo.discounts.tags.add({ hostId: list.hostId, phone: p.phone, tag: list.tag, name: p.name, createdAt: now.toISOString() }, grantOf(list.id));
      const member: GuestListMember = { id: row?.id ?? newId("glm"), listId, listingId, phone: p.phone, name: p.name ?? row?.name ?? null, bookingId: booking?.id ?? null, addedBy: ctx.user.id, createdAt: now.toISOString(), removedAt: null };
      if (row) await repo.guestLists.members.update(row.id, { name: member.name, bookingId: member.bookingId, addedBy: member.addedBy, createdAt: member.createdAt, removedAt: null });
      else await repo.guestLists.members.insert(member);
      added++;
    }
    if (added) await audit(ctx, listingId, "guest_list.added", { listId, name: list.name, phones: people.map((p) => p.phone), added, already, summary: `${added} ${added === 1 ? "person" : "people"} added to the guest list ${list.name}` });
  });
  for (const id of bookings) await grantEntitlements(id);
  return { setup: await buildView(listingId), added, already, bad };
}

/**
 * Take someone off a list: their tag (as the list gave it) goes, and their complimentary booking is cancelled unless
 * some of it was already used (then it stays, and only the unused part is left to them).
 */
export async function removeGuest(ctx: HostContext, listingId: string, listId: string, memberId: string, now = new Date()): Promise<GuestListsSetup> {
  await listingOf(ctx, listingId);
  const list = await listOf(listingId, listId);
  const m = await repo.guestLists.members.byId(memberId);
  if (!m || m.listId !== listId || m.removedAt) throw notFound("That person isn't on this list");
  await dropMember(ctx, list, m, now);
  await audit(ctx, listingId, "guest_list.removed", { listId, name: list.name, phone: m.phone, summary: `${m.name || "Someone"} taken off the guest list ${list.name}` });
  return buildView(listingId);
}

async function dropMember(ctx: HostContext, list: GuestList, m: GuestListMember, now: Date) {
  if (m.bookingId) {
    const b = await repo.bookings.byId(m.bookingId);
    if (b && (b.status === "confirmed" || b.status === "checked_in")) {
      try {
        await cancelByHost(ctx, b.id, { reason: `Removed from the guest list “${list.name}”`, notify: false }, now);
      } catch {
        // Already used in part (let in, or an add-on taken): the booking stays as the record of that.
      }
    }
  }
  await repo.discounts.tags.removeGranted(list.hostId, m.phone, list.tag, grantOf(list.id));
  await repo.guestLists.members.update(m.id, { removedAt: now.toISOString() });
}

/** Delete a list: everyone comes off it (as `removeGuest`), then its discount rules and the list itself go. */
export async function deleteGuestList(ctx: HostContext, listingId: string, listId: string, now = new Date()): Promise<GuestListsSetup> {
  await listingOf(ctx, listingId);
  const list = await listOf(listingId, listId);
  for (const m of await repo.guestLists.members.byList(listId)) if (!m.removedAt) await dropMember(ctx, list, m, now);
  for (const id of [list.ticketRuleId, list.stallRuleId]) if (id && (await repo.discounts.rules.byId(id))) await repo.discounts.rules.remove(id);
  await repo.guestLists.remove(listId);
  await audit(ctx, listingId, "guest_list.deleted", { listId, name: list.name, summary: `Guest list deleted: ${list.name}` });
  await bumpOpsVersion(listingId);
  return buildView(listingId);
}
