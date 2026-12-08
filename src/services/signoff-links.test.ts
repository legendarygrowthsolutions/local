
import { describe, expect, it } from "vitest";
import type { User } from "@/contracts";
import { repo } from "@/repositories";
import { bookingRow, makeListing } from "@/test/fixtures";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "./errors";
import { listModeration } from "./admin";
import { getMyBooking } from "./bookings";
import { hostDashboard, resolveHostContext, saveListing } from "./host";
import { startOrganiser } from "./organiser";

setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

/** Finds the object with this id anywhere in a returned tree (rows may be nested). */
function findById(tree: unknown, id: string): Record<string, unknown> | undefined {
  if (Array.isArray(tree)) {
    for (const x of tree) {
      const f = findById(x, id);
      if (f) return f;
    }
    return undefined;
  }
  if (tree && typeof tree === "object") {
    if ((tree as { id?: unknown }).id === id) return tree as Record<string, unknown>;
    for (const v of Object.values(tree)) {
      const f = findById(v, id);
      if (f) return f;
    }
  }
  return undefined;
}

async function standaloneHost(brand: string) {
  const user = await makeUser();
  const host = await startOrganiser(user.id, { brandName: brand });
  const ctx = (await resolveHostContext(user as User, host.id))!;
  return { user, host, ctx };
}

async function privateLiveListing(hostId: string, cityId: string) {
  const token = `signoff${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
  const { listing } = await makeListing({
    listing: {
      hostId,
      cityId,
      visibility: "private",
      shareToken: token,
      status: "live",
      categoryId: "cat_private-event",
      templateId: "tpl_private_free",
      areaId: null,
      venueName: null,
      address: null,
      lat: null,
      lng: null,
    },
  });
  return listing;
}

describe("private links (Plan 11a)", () => {
  it("a private booking's view href starts with /x/", async () => {
    const { host } = await standaloneHost("Link Co");
    const listing = await privateLiveListing(host.id, host.cityId);
    const guest = await makeUser();
    const booking = bookingRow({
      userId: guest.id,
      kind: "listing",
      listingId: listing.id,
      cityId: listing.cityId,
      status: "confirmed",
    });
    await repo.bookings.insert(booking);
    const view = await getMyBooking(guest.id, booking.id);
    expect(view.href).toMatch(/^\/x\//);
    expect(view.href).toBe(`/x/${listing.shareToken}`);
  });

  it("the host dashboard href for a private listing starts with /x/", async () => {
    const { host, ctx } = await standaloneHost("Host Co");
    const listing = await privateLiveListing(host.id, host.cityId);
    const dash = await hostDashboard(ctx);
    const row = findById(dash, listing.id);
    expect(row?.publicHref).toMatch(/^\/x\//);
    expect(row?.publicHref).toBe(`/x/${listing.shareToken}`);
  });

  it("the admin href for a private listing starts with /x/", async () => {
    const { host } = await standaloneHost("Admin Co");
    const listing = await privateLiveListing(host.id, host.cityId);
    const rows = await listModeration("live");
    const row = findById(rows, listing.id);
    expect(row?.publicHref).toMatch(/^\/x\//);
    expect(row?.publicHref).toBe(`/x/${listing.shareToken}`);
  });
});

describe("venue save guard (Plan 11b)", () => {
  it("a standalone host of venue type cannot save a venue (403)", async () => {
    const { host, user } = await standaloneHost("Court Co");
    await repo.hosts.update(host.id, { type: "venue" });
    const ctx = (await resolveHostContext(user as User, host.id))!;
    expect(ctx.host.mode).toBe("standalone");
    expect(await err(saveListing(ctx, { kind: "venue" } as never, false))).toMatchObject({
      status: 403,
      code: "organiser_private_only",
    });
  });

  it("a marketplace host of venue type saves a venue and gets it back", async () => {
    const { host, user } = await standaloneHost("Venue Co");
    await repo.hosts.update(host.id, { type: "venue", mode: "marketplace" });
    const ctx = (await resolveHostContext(user as User, host.id))!;
    expect(ctx.host.mode).toBe("marketplace");
    const area = (await repo.areas.listByCity(ctx.host.cityId))[0];
    const saved = await saveListing(ctx, {
      kind: "venue",
      name: "Venue Co Courts",
      summary: "Two indoor pickleball courts near the centre",
      description: "Two indoor pickleball courts with floodlights, changing rooms and parking on site for all players.",
      areaId: area.id,
      address: "12 Sports Lane, Nagpur",
      media: [],
      amenities: ["Parking"],
      templateId: "tpl_court_60",
      courts: [{ name: "Court 1", sport: "pickleball", indoor: true, surface: "wood", slotLengthMins: 60, priceBase: 0, pricePeak: 0 }],
      openMins: 360,
      closeMins: 1320,
      advanceDays: 7,
      maxMins: 120,
      bufferMins: 0,
      peakWeekdayEvenings: false,
      peakWeekends: false,
      thingsToKnow: [],
    } as never, false);
    expect(saved.id).toBeTruthy();
    expect(await repo.venues.byId(saved.id)).toMatchObject({ name: "Venue Co Courts", hostId: host.id });
  });
});
