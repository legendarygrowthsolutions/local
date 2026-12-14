import { describe, expect, it } from "vitest";
import { repo } from "@/repositories";
import { hashPassword, verifyPassword } from "@/lib/password";
import { newShareToken } from "@/lib/share-token";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { newPrivateEvent } from "@/features/host-wizard/private";
import { holdBooking } from "./bookings";
import { resolveHostContext, saveListing } from "./host";
import { getListingByToken, getListingDetailById, resolveShareLink } from "./discover";
import { ServiceError } from "./errors";
import { isUnlocked, setListingPassword, UNLOCK_TRIES, unlockWithPassword } from "./private-access";

setupTestDb();

const PASSWORD = "garden-party";

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code };
    throw e;
  }
  return null;
}

/** A live private listing whose link is password-protected. */
async function locked() {
  const token = newShareToken();
  const made = await makeListing({ listing: { visibility: "private", status: "live", shareToken: token, inviteOnly: false } });
  await repo.listings.setPasswordHash(made.listing.id, hashPassword(PASSWORD));
  return { ...made, token, listing: (await repo.listings.byId(made.listing.id))! };
}

describe("password hashing", () => {
  it("verifies the right password only, and salts each hash", () => {
    const h = hashPassword(PASSWORD);
    expect(verifyPassword(PASSWORD, h)).toBe(true);
    expect(verifyPassword("garden-partx", h)).toBe(false);
    expect(verifyPassword(PASSWORD, "junk")).toBe(false);
    expect(hashPassword(PASSWORD)).not.toBe(h);
  });
});

describe("password-protected private events", () => {
  it("a listing says it has a password but never carries the hash", async () => {
    const { listing } = await locked();
    expect(listing.hasPassword).toBe(true);
    expect(JSON.stringify(listing)).not.toContain("s1.");
    expect("passwordHash" in listing).toBe(false);
  });

  it("the link alone is locked: no detail by token, by id or through a hold", async () => {
    const u = await makeUser();
    const { listing, tickets, token } = await locked();
    expect(await resolveShareLink(token)).toEqual({ state: "locked", listingId: listing.id });
    expect(await getListingByToken(token)).toBeNull();
    expect(await err(getListingDetailById(listing.id, { token }))).toMatchObject({ status: 403, code: "password_required" });
    const req = { kind: "listing" as const, targetId: listing.id, tickets: [{ ticketTypeId: tickets[0].id, qty: 1 }], attendee: attendee(), shareToken: token };
    expect(await err(holdBooking(u.id, req))).toMatchObject({ status: 403, code: "password_required" });
    expect(await err(holdBooking(u.id, req, new Date(), "forged-proof"))).toMatchObject({ status: 403, code: "password_required" });
  });

  it("a wrong password is refused and the right one opens the page and lets a guest book", async () => {
    const u = await makeUser();
    const { listing, tickets, token } = await locked();
    expect(await err(unlockWithPassword(token, "nope", "1.1.1.1"))).toMatchObject({ status: 400, code: "wrong_password" });
    const { listingId, proof } = await unlockWithPassword(token, PASSWORD, "1.1.1.1");
    expect(listingId).toBe(listing.id);
    const link = await resolveShareLink(token, () => proof);
    expect(link.state === "open" && link.detail.listing.id).toBe(listing.id);
    expect((await getListingDetailById(listing.id, { token, unlock: proof })).listing.id).toBe(listing.id);
    const hold = await holdBooking(u.id, { kind: "listing", targetId: listing.id, tickets: [{ ticketTypeId: tickets[0].id, qty: 1 }], attendee: attendee(), shareToken: token }, new Date(), proof);
    expect(hold.listingId).toBe(listing.id);
  });

  it("the password never replaces the link: the proof without the token still gets nothing", async () => {
    const { listing, token } = await locked();
    const { proof } = await unlockWithPassword(token, PASSWORD, "1.1.1.1");
    expect(await err(getListingDetailById(listing.id, { unlock: proof }))).toMatchObject({ status: 404 });
    expect(await err(getListingDetailById(listing.id, { token: "bad", unlock: proof }))).toMatchObject({ status: 404 });
  });

  it("changing the password locks out earlier guests; removing it opens the link again", async () => {
    const { listing, token } = await locked();
    const { proof } = await unlockWithPassword(token, PASSWORD, "1.1.1.1");
    await repo.listings.setPasswordHash(listing.id, hashPassword("new-one"));
    expect(await isUnlocked({ id: listing.id, hasPassword: true }, proof)).toBe(false);
    expect((await resolveShareLink(token, () => proof)).state).toBe("locked");
    await repo.listings.setPasswordHash(listing.id, null);
    expect((await resolveShareLink(token)).state).toBe("open");
  });

  it("a proof for one event doesn't open another with the same password", async () => {
    const a = await locked();
    const b = await locked();
    const { proof } = await unlockWithPassword(a.token, PASSWORD, "1.1.1.1");
    expect((await resolveShareLink(b.token, () => proof)).state).toBe("locked");
  });

  it("guesses are limited per event and address", async () => {
    const { token } = await locked();
    const scale = Math.max(1, Number(process.env.RATE_LIMIT_SCALE) || 1);
    for (let i = 0; i < UNLOCK_TRIES * scale; i++) await err(unlockWithPassword(token, "nope", "9.9.9.9"));
    expect(await err(unlockWithPassword(token, PASSWORD, "9.9.9.9"))).toMatchObject({ status: 429 });
    expect((await unlockWithPassword(token, PASSWORD, "8.8.8.8")).proof).toBeTruthy();
  });
});

describe("a regular (marketplace) host", () => {
  it("creates a private event that is live at once with a share link, and can put a password on it", async () => {
    const ctx = (await resolveHostContext((await repo.users.byId("u_venue"))!))!;
    expect(ctx.host.mode).toBe("marketplace");
    const input = { ...newPrivateEvent(), title: "Terrace dinner for friends", summary: "A small dinner for people we know.", description: "Dinner on the terrace for invited friends. Bring a jacket, it gets cold after nine." };
    const { id, status } = await saveListing(ctx, input, true);
    expect(status).toBe("live");
    const listing = (await repo.listings.byId(id))!;
    expect(listing).toMatchObject({ visibility: "private", status: "live" });
    expect(listing.shareToken).toBeTruthy();
    expect(listing.hasPassword).toBeUndefined();
    const token = listing.shareToken!;
    expect((await resolveShareLink(token)).state).toBe("open");

    expect(await err(setListingPassword(ctx, id, "abc"))).toMatchObject({ status: 400 });
    expect(await setListingPassword(ctx, id, PASSWORD)).toEqual({ hasPassword: true });
    expect((await resolveShareLink(token)).state).toBe("locked");
    const { proof } = await unlockWithPassword(token, PASSWORD, "2.2.2.2");
    expect((await resolveShareLink(token, () => proof)).state).toBe("open");
    expect(await setListingPassword(ctx, id, null)).toEqual({ hasPassword: false });
    expect((await resolveShareLink(token)).state).toBe("open");
  });
});
