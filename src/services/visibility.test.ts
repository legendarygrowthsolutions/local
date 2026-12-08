
import { describe, expect, it } from "vitest";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { holdBooking } from "./bookings";
import { getCategories, getTopCategories } from "./catalog";
import { getHome, getListingByToken, getListingDetailById, searchListings } from "./discover";
import { ServiceError } from "./errors";
import { newShareToken } from "@/lib/share-token";
import { isBookableByLink, isPublic } from "./visibility";
import { getListingDetail } from "./discover";

describe("slug detail never serves a private listing", () => {
  it("getListingDetail throws notFound for a private listing's slug", async () => {
    const l = await privateListing();
    const city = await repo.cities.byId(l.listing.cityId);
    expect(await err(getListingDetail(city!.slug, l.listing.slug))).toMatchObject({ status: 404 });
  });
});

setupTestDb();

let TOKEN = "";

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code };
    throw e;
  }
  return null;
}

async function privateListing() {
  TOKEN = newShareToken();
  return makeListing({ listing: { visibility: "private", status: "live", shareToken: TOKEN, inviteOnly: false } });
}

describe("private listings", () => {
  it("are excluded from discovery and search", async () => {
    const { listing } = await privateListing();
    const res = await searchListings({ city: "mumbai", pageSize: 100 });
    expect(res.items.some((c) => c.id === listing.id)).toBe(false);
  });

  it("detail is refused without the token and served with it", async () => {
    const { listing } = await privateListing();
    expect(await err(getListingDetailById(listing.id))).toMatchObject({ status: 404 });
    const d = await getListingDetailById(listing.id, { token: TOKEN });
    expect(d.listing.id).toBe(listing.id);
  });

  it("getListingByToken resolves the live private listing and nulls a bad token", async () => {
    const { listing } = await privateListing();
    expect((await getListingByToken(TOKEN))?.listing.id).toBe(listing.id);
    expect(await getListingByToken("tok_wrong_xxxxxxxxxxxxxxxxxx")).toBeNull();
  });

  it("isBookableByLink needs live, private and a matching token; never public", async () => {
    const { listing } = await privateListing();
    const host = (await repo.hosts.byId(listing.hostId))!;
    expect(isBookableByLink(listing, host, TOKEN)).toBe(true);
    expect(isBookableByLink(listing, host, "nope")).toBe(false);
    expect(isBookableByLink(listing, host, null)).toBe(false);
    expect(await isPublic(listing)).toBe(false);
  });

  it("holds by token and refuses a bad one", async () => {
    const u = await makeUser();
    const { listing, tickets } = await privateListing();
    const hold = await holdBooking(u.id, {
      kind: "listing",
      targetId: listing.id,
      tickets: [{ ticketTypeId: tickets[0].id, qty: 1 }],
      attendee: attendee(),
      shareToken: TOKEN,
    });
    expect(hold.listingId).toBe(listing.id);
    expect(
      await err(
        holdBooking(u.id, {
          kind: "listing",
          targetId: listing.id,
          tickets: [{ ticketTypeId: tickets[0].id, qty: 1 }],
          attendee: attendee(),
          shareToken: "bad",
        }),
      ),
    ).toMatchObject({ status: 404 });
  });

  it("hidden categories are left out of the category lists", async () => {
    const top = await getTopCategories();
    expect(top.some((c) => c.slug === "private-event")).toBe(false);
    expect((await getCategories()).some((c) => c.slug === "private-event")).toBe(false);
  });

  it("hidden categories never appear in a city's home categories or rails", async () => {
    for (const city of ["mumbai", "pune", "nagpur"]) {
      const home = await getHome(city, null);
      expect(home.categories.some((c) => c.slug === "private-event")).toBe(false);
      expect(home.rails.some((r) => r.items.some((i) => i.categorySlug === "private-event"))).toBe(false);
    }
  });
});
