import { beforeAll, describe, expect, it, vi } from "vitest";
import type { OpsPermission } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { resolveOpsContext, type OpsContext } from ".";
import { addMenuItem, addMenuItems, boothMenu, removeMenuItem, updateMenuItem } from "./menu";
import { opsState } from "./state";

const DAY1 = new Date("2026-12-23T18:00:00+05:30");
vi.setSystemTime(DAY1);
setupTestDb(DAY1);

const L = D.listingId;
const B = D.booths;

async function staffCtx(permissions: OpsPermission[], boothIds: string[] | null): Promise<OpsContext> {
  const user = await makeUser();
  await repo.festival.staff.insert({ id: newId("es"), listingId: L, phone: user.phone, userId: user.id, name: "Vendor", boothIds, permissions, status: "active", createdAt: DAY1.toISOString() });
  return (await resolveOpsContext(user, L))!;
}
const status = async (p: Promise<unknown>) => p.then(() => 200, (e: { status?: number }) => e.status ?? 500);

describe("a vendor's own menu", () => {
  let vendor: OpsContext;
  beforeAll(async () => {
    await seedFestivalDemo(rootDb());
    vendor = await staffCtx(["charge", "menu", "lookup"], [B.chai]);
  });

  it("adds, reprices, switches off and removes items at their booth, bumping the version and logging each change", async () => {
    const v0 = await repo.listings.opsVersion(L);
    const added = (await addMenuItem(vendor, B.chai, { name: "Bun Maska", price: 40, active: true })).find((i) => i.name === "Bun Maska")!;
    expect(added).toMatchObject({ boothId: B.chai, price: 40, active: true });
    expect((await opsState(vendor, DAY1)).booths.find((b) => b.id === B.chai)!.items.some((i) => i.id === added.id)).toBe(true);

    await updateMenuItem(vendor, B.chai, added.id, { price: 45 });
    await updateMenuItem(vendor, B.chai, added.id, { active: false });
    // Off the menu for the charge screen, still listed for the vendor to switch back on.
    expect((await opsState(vendor, DAY1)).booths.find((b) => b.id === B.chai)!.items.some((i) => i.id === added.id)).toBe(false);
    expect((await boothMenu(vendor, B.chai)).find((i) => i.id === added.id)).toMatchObject({ price: 45, active: false });

    await removeMenuItem(vendor, B.chai, added.id);
    expect((await boothMenu(vendor, B.chai)).some((i) => i.id === added.id)).toBe(false);
    expect(await repo.listings.opsVersion(L)).toBe(v0 + 4);
    const log = (await repo.festival.opsEvents.listByListing(L, { operatorId: vendor.user.id })).filter((e) => e.kind === "setup.menu");
    expect(log).toHaveLength(4);
    expect(log.every((e) => e.boothId === B.chai)).toBe(true);
  });

  it("adds many items in one step, leaving out names already on the menu", async () => {
    const v0 = await repo.listings.opsVersion(L);
    const before = await boothMenu(vendor, B.chai);
    const known = before[0].name;
    const after = await addMenuItems(vendor, B.chai, { items: [{ name: "Bulk Samosa", price: 25, active: true }, { name: known.toUpperCase(), price: 1, active: true }, { name: "Bulk Jalebi", price: 60, active: true }, { name: "bulk samosa", price: 30, active: true }] });
    expect(after).toHaveLength(before.length + 2);
    expect(after.slice(-2).map((i) => [i.name, i.price])).toEqual([["Bulk Samosa", 25], ["Bulk Jalebi", 60]]);
    expect(after.at(-1)!.sort).toBeGreaterThan(after.at(-2)!.sort);
    // One version bump and one log row for the whole batch.
    expect(await repo.listings.opsVersion(L)).toBe(v0 + 1);
    const log = (await repo.festival.opsEvents.listByListing(L, { operatorId: vendor.user.id })).filter((e) => e.kind === "setup.menu" && e.data?.action === "added_many");
    expect(log).toHaveLength(1);
    expect(log[0].data).toMatchObject({ count: 2, booth: expect.any(String) });

    expect(await status(addMenuItems(vendor, B.chai, { items: [{ name: "Bulk Samosa", price: 25, active: true }] }))).toBe(400);
    expect(await status(addMenuItems(vendor, B.food, { items: [{ name: "Elsewhere", price: 25, active: true }] }))).toBe(403);
    for (const i of after.slice(-2)) await removeMenuItem(vendor, B.chai, i.id);
  });

  it("is refused at another vendor's booth, at a booth without a menu, and without the permission", async () => {
    expect(await status(addMenuItem(vendor, B.food, { name: "X", price: 10, active: true }))).toBe(403);
    expect(await status(boothMenu(vendor, B.food))).toBe(403);
    const anyBooth = await staffCtx(["charge", "menu"], null);
    expect(await status(addMenuItem(anyBooth, B.movie, { name: "X", price: 10, active: true }))).toBe(400);
    const cashier = await staffCtx(["charge", "lookup"], [B.chai]);
    expect(await status(addMenuItem(cashier, B.chai, { name: "X", price: 10, active: true }))).toBe(403);
    const foodItem = (await repo.festival.boothItems.listByBooth(B.food))[0];
    expect(await status(updateMenuItem(vendor, B.chai, foodItem.id, { price: 1 }))).toBe(404);
  });
});
