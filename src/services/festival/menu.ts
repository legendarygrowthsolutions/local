import "server-only";
import type { z } from "zod";
import type { BoothItem, BoothItemBulkSchema, BoothItemInputSchema } from "@/contracts";
import { menuNameKey } from "@/lib/festival/menu-bulk";
import { repo } from "@/repositories";
import { newId } from "@/lib/crypto";
import { badRequest, forbidden, notFound } from "../errors";
import { bumpOpsVersion } from "./config";
import { opsBooth, type OpsContext } from "./ops-context";
import type { BoothItemPatch } from "./setup";

/**
 * A booth's menu in the staff portal. Stall staff with the `menu` permission only switch items on and off (out of
 * stock), at the booths they are assigned to. Adding, renaming, repricing and removing items is the organiser's: an
 * event manager here, or the setup screens in the host console.
 * Like the setup screens, every change bumps the event's version (devices re-price within seconds)
 * and writes a `setup.menu` row to the activity log.
 */

const brief = (i: Pick<BoothItem, "name" | "price" | "active">) => ({ name: i.name, price: i.price, active: i.active });

async function menuBooth(ctx: OpsContext, boothId: string) {
  const booth = await opsBooth(ctx, boothId, "menu");
  if (booth.type !== "fnb") throw badRequest("Only food and drinks booths have a menu");
  return booth;
}

/** What is on the menu and what it costs is the organiser's decision, whatever a stall's staff are allowed to do. */
function assertEditsMenu(ctx: OpsContext) {
  if (!ctx.isManager) throw forbidden("Only the event's organiser can change the menu. You can switch items on and off.");
}

async function log(ctx: OpsContext, boothId: string, data: Record<string, unknown>) {
  await repo.festival.opsEvents.insert({ id: newId("oe"), listingId: ctx.listing.id, kind: "setup.menu", boothId, operatorId: ctx.user.id, cardId: null, bookingId: null, data: { ...data, from: "staff_portal" }, createdAt: new Date().toISOString() });
}

/** Every item on the booth's menu, switched-off ones included. */
export async function boothMenu(ctx: OpsContext, boothId: string): Promise<BoothItem[]> {
  await menuBooth(ctx, boothId);
  return repo.festival.boothItems.listByBooth(boothId);
}

export async function addMenuItem(ctx: OpsContext, boothId: string, input: z.infer<typeof BoothItemInputSchema>): Promise<BoothItem[]> {
  assertEditsMenu(ctx);
  await repo.transaction(async () => {
    const booth = await menuBooth(ctx, boothId);
    const menu = await repo.festival.boothItems.listByBooth(boothId);
    if (menu.length >= 200) throw badRequest("This menu is full. Remove an item first.");
    const item = await repo.festival.boothItems.insert({ id: newId("bi"), boothId, listingId: ctx.listing.id, name: input.name, price: input.price, active: input.active ?? true, sort: menu.reduce((m, x) => Math.max(m, x.sort + 1), 0) });
    await log(ctx, boothId, { action: "added", booth: booth.name, itemId: item.id, after: brief(item) });
    await bumpOpsVersion(ctx.listing.id);
  });
  return repo.festival.boothItems.listByBooth(boothId);
}

/**
 * Add many items in one step: one version bump, one activity-log row. Names already on the menu
 * (or repeated in the list) are left out rather than failing the whole batch.
 */
export async function addMenuItems(ctx: OpsContext, boothId: string, input: z.infer<typeof BoothItemBulkSchema>): Promise<BoothItem[]> {
  assertEditsMenu(ctx);
  await repo.transaction(async () => {
    const booth = await menuBooth(ctx, boothId);
    const menu = await repo.festival.boothItems.listByBooth(boothId);
    const taken = new Set(menu.map((i) => menuNameKey(i.name)));
    const fresh = input.items.filter((i) => {
      const key = menuNameKey(i.name);
      return taken.has(key) ? false : (taken.add(key), true);
    });
    if (!fresh.length) throw badRequest("All of those are already on the menu.");
    if (menu.length + fresh.length > 200) throw badRequest(`A menu holds 200 items. This one has room for ${Math.max(0, 200 - menu.length)} more.`);
    let sort = menu.reduce((m, x) => Math.max(m, x.sort + 1), 0);
    const added: BoothItem[] = [];
    for (const i of fresh) added.push(await repo.festival.boothItems.insert({ id: newId("bi"), boothId, listingId: ctx.listing.id, name: i.name, price: i.price, active: i.active ?? true, sort: sort++ }));
    await log(ctx, boothId, { action: "added_many", booth: booth.name, count: added.length, items: added.map((i) => ({ itemId: i.id, ...brief(i) })) });
    await bumpOpsVersion(ctx.listing.id);
  });
  return repo.festival.boothItems.listByBooth(boothId);
}

async function itemOf(ctx: OpsContext, boothId: string, itemId: string) {
  const item = await repo.festival.boothItems.byId(itemId);
  if (!item || item.boothId !== boothId || item.listingId !== ctx.listing.id) throw notFound("Menu item not found");
  return item;
}

export async function updateMenuItem(ctx: OpsContext, boothId: string, itemId: string, patch: BoothItemPatch): Promise<BoothItem[]> {
  if (Object.entries(patch).some(([k, v]) => k !== "active" && v !== undefined)) assertEditsMenu(ctx);
  await repo.transaction(async () => {
    const booth = await menuBooth(ctx, boothId);
    const prev = await itemOf(ctx, boothId, itemId);
    const next = { ...brief(prev), ...patch };
    await repo.festival.boothItems.update(itemId, next);
    await log(ctx, boothId, { action: "changed", booth: booth.name, itemId, before: brief(prev), after: next });
    await bumpOpsVersion(ctx.listing.id);
  });
  return repo.festival.boothItems.listByBooth(boothId);
}

/** Take an item off the menu for good. Past charges keep their own copy of its name and price. */
export async function removeMenuItem(ctx: OpsContext, boothId: string, itemId: string): Promise<BoothItem[]> {
  assertEditsMenu(ctx);
  await repo.transaction(async () => {
    const booth = await menuBooth(ctx, boothId);
    const prev = await itemOf(ctx, boothId, itemId);
    await repo.festival.boothItems.remove(itemId);
    await log(ctx, boothId, { action: "removed", booth: booth.name, itemId, before: brief(prev) });
    await bumpOpsVersion(ctx.listing.id);
  });
  return repo.festival.boothItems.listByBooth(boothId);
}
