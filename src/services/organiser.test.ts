
import { describe, expect, it } from "vitest";
import type { User } from "@/contracts";
import { repo } from "@/repositories";
import { addDays, todayIST, toISO } from "@/lib/time";
import { attendee, bookingRow } from "@/test/fixtures";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "./errors";
import { decideHost, decideListing, decideRevision } from "./admin";
import { applyAsHost, checkIn, hostDashboard, resolveHostContext, saveListing } from "./host";
import { cancelByHost } from "./host-ops";
import { canOperate, regenerateShareToken, requestPublicUpgrade, startOrganiser } from "./organiser";
import { isBookableByLink } from "./visibility";

setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  throw new Error("expected a ServiceError");
}

const privateInput = (title: string, extra: Record<string, unknown> = {}) => ({
  kind: "event" as const,
  visibility: "private" as const,
  title,
  categoryId: "cat_private-event",
  templateId: "tpl_private_free",
  subcategoryId: null,
  summary: "A private gathering for friends",
  description: "A private gathering with enough description for the listing wizard to accept it without complaint.",
  ageLimit: "all" as const,
  languages: ["English"],
  areaId: null,
  venueName: null,
  address: "12 Hill Road, Sitabuldi, Nagpur",
  media: [],
  sessions: [{ date: addDays(todayIST(), 6), startMins: 1200, endMins: 1320, capacity: 0, label: "" }],
  tickets: [{ name: "Entry", description: "", price: 0, qty: 40, perOrderMax: 4, isPass: false, sessionIndex: null }],
  thingsToKnow: ["Doors at 7:30"],
  formFields: [],
  externalUrl: null,
  ...extra,
});

async function organiserCtx(brandName = "Test Organiser") {
  const user: User = await makeUser({ name: "Organiser" });
  const host = await startOrganiser(user.id, { brandName });
  const ctx = (await resolveHostContext(user, host.id))!;
  return { user, host, ctx };
}

describe("organiser sign-up", () => {
  it("returns an approved organiser", async () => {
    const { host } = await organiserCtx();
    expect(host).toMatchObject({ type: "organiser", status: "approved", kycStatus: "none" });
  });

  it("returns the same host when signing up again", async () => {
    const { user, host } = await organiserCtx();
    const again = await startOrganiser(user.id, { brandName: "Other Name" });
    expect(again.id).toBe(host.id);
  });
});

describe("private events", () => {
  it("a private free save goes live with a 22-char token and no revision", async () => {
    const { ctx } = await organiserCtx();
    const saved = await saveListing(ctx, privateInput("Garden party") as never, true);
    expect(saved.pendingReview).toBe(false);
    const listing = await repo.listings.byId(saved.id);
    expect(listing).toMatchObject({ status: "live", visibility: "private" });
    expect(listing!.shareToken!.length).toBeGreaterThanOrEqual(22);
    expect(await repo.revisions.pendingFor(saved.id)).toBeNull();
  });

  it("an edit of a live private listing stays live", async () => {
    const { ctx } = await organiserCtx();
    const saved = await saveListing(ctx, privateInput("Birthday") as never, true);
    const edited = await saveListing(ctx, privateInput("Birthday, renamed") as never, true, saved.id);
    expect(edited).toMatchObject({ id: saved.id, status: "live", pendingReview: false });
    expect((await repo.listings.byId(saved.id))!.status).toBe("live");
  });

  it("a paid private save without verified KYC throws", async () => {
    const { ctx } = await organiserCtx();
    const paid = privateInput("Ticketed bash", {
      templateId: "tpl_private_ticketed",
      tickets: [{ name: "Entry", description: "", price: 299, qty: 40, perOrderMax: 4, isPass: false, sessionIndex: null }],
    });
    expect(await err(saveListing(ctx, paid as never, true))).toMatchObject({ status: 403, code: "kyc_required" });
  });

  it("an organiser saving a public listing gets 403", async () => {
    const { ctx } = await organiserCtx();
    const pub = { ...privateInput("Public show"), visibility: "public" as const, templateId: "tpl_private_free" };
    expect(await err(saveListing(ctx, pub as never, true))).toMatchObject({ status: 403, code: "organiser_private_only" });
  });
});

describe("public upgrade", () => {
  it("requestPublicUpgrade sets pending, and private saves still work", async () => {
    const { host, ctx } = await organiserCtx();
    const upgraded = await requestPublicUpgrade(host.id);
    expect(upgraded).toMatchObject({ type: "organiser", status: "pending" });
    expect(canOperate(upgraded)).toBe(true);
    const saved = await saveListing(ctx, privateInput("Still private") as never, true);
    expect(saved.pendingReview).toBe(false);
  });

  it("admin approve flips a standalone host to marketplace mode", async () => {
    const { host } = await organiserCtx();
    await requestPublicUpgrade(host.id);
    const approved = await decideHost(host.id, "approved");
    expect(approved).toMatchObject({ type: "organiser", mode: "marketplace", status: "approved" });
  });

  it("admin reject restores a standalone host to approved", async () => {
    const { host } = await organiserCtx();
    await requestPublicUpgrade(host.id);
    const rejected = await decideHost(host.id, "rejected", "Not yet");
    expect(rejected).toMatchObject({ type: "organiser", mode: "standalone", status: "approved" });
  });

  it("admin 'changes requested' keeps the organiser running private events, with the note", async () => {
    const { user, host, ctx: first } = await organiserCtx();
    const saved = await saveListing(first, privateInput("Supper club") as never, true);
    await requestPublicUpgrade(host.id);
    const sentBack = await decideHost(host.id, "changes", "Add a profile photo and bio");
    expect(sentBack).toMatchObject({ mode: "standalone", status: "approved", reviewNote: "Add a profile photo and bio" });
    expect(canOperate(sentBack!)).toBe(true);
    // Share links keep working and the console still saves private events.
    const listing = (await repo.listings.byId(saved.id))!;
    expect(isBookableByLink(listing, sentBack!, listing.shareToken)).toBe(true);
    const ctx = (await resolveHostContext(user, host.id))!;
    expect((await saveListing(ctx, privateInput("Supper club, round two") as never, true)).status).toBe("live");
    // Resubmitting clears the note.
    expect(await requestPublicUpgrade(host.id)).toMatchObject({ status: "pending", reviewNote: null });
  });
});

describe("share token", () => {
  it("regenerateShareToken changes the token", async () => {
    const { ctx } = await organiserCtx();
    const saved = await saveListing(ctx, privateInput("Rotate me") as never, true);
    const before = (await repo.listings.byId(saved.id))!.shareToken;
    const next = await regenerateShareToken(ctx, saved.id);
    expect(next).not.toBe(before);
    expect((await repo.listings.byId(saved.id))!.shareToken).toBe(next);
  });

  it("regenerateShareToken throws for another host's listing", async () => {
    const { ctx } = await organiserCtx();
    const saved = await saveListing(ctx, privateInput("Mine") as never, true);
    const other = await organiserCtx("Other Host");
    expect(await err(regenerateShareToken(other.ctx, saved.id))).toMatchObject({ status: 404 });
  });
});

describe("pending organiser console operations", () => {
  const PDF = "data:application/pdf;base64," + Buffer.from("%PDF-1.4 test").toString("base64");

  it("a pending organiser checks in and cancels its own private bookings", async () => {
    const { user, host, ctx: first } = await organiserCtx();
    const saved = await saveListing(first, privateInput("Pending bash") as never, true);
    await requestPublicUpgrade(host.id);
    const ctx = (await resolveHostContext(user, host.id))!;
    expect(ctx.host.status).toBe("pending");

    const day = addDays(todayIST(), 6);
    const starts = toISO(day, 1200);
    const ends = toISO(day, 1320);
    const guest = await makeUser({ name: "Guest" });
    const toCheckIn = bookingRow({ userId: guest.id, listingId: saved.id, status: "confirmed", startsAt: starts, endsAt: ends, attendee: attendee("Guest") });
    const toCancel = bookingRow({ userId: guest.id, listingId: saved.id, status: "confirmed", startsAt: starts, endsAt: ends, attendee: attendee("Guest Two") });
    await repo.bookings.insert(toCheckIn);
    await repo.bookings.insert(toCancel);

    expect((await checkIn(ctx, toCheckIn.code, new Date(starts))).result).toBe("ok");
    const cancelled = await cancelByHost(ctx, toCancel.id, {});
    expect(cancelled.booking.status).toBe("cancelled");
  });

  it("a pending organiser cannot turn a private listing public on edit", async () => {
    const { user, host, ctx: first } = await organiserCtx();
    const saved = await saveListing(first, privateInput("Stay private") as never, true);
    await requestPublicUpgrade(host.id);
    const ctx = (await resolveHostContext(user, host.id))!;
    const flipped = { ...privateInput("Stay private"), visibility: "public" as const, templateId: "tpl_private_free" };
    expect(await err(saveListing(ctx, flipped as never, true, saved.id))).toMatchObject({ status: 403, code: "organiser_private_only" });
  });

  it("a pending normal host is still refused console operations", async () => {
    const user = await makeUser({ name: "Normal Host" });
    const app = {
      type: "community" as const, brandName: "Normal Host", cityId: "c_pune", contactName: "N", email: "", instagram: "", website: "", bio: "We host community meetups in Pune.",
      expectedPerMonth: "1–2" as const, wantsPaid: false, gstin: "", documents: [{ kind: "pan" as const, fileName: "pan.pdf", data: PDF }, { kind: "bank" as const, fileName: "b.pdf", data: PDF }],
    };
    const h = (await applyAsHost(user, app as never))!;
    expect(h.status).toBe("pending");
    const ctx = (await resolveHostContext(user, h.id))!;
    expect(await err(hostDashboard(ctx))).toMatchObject({ status: 403, code: "not_approved" });
  });

  it("a pending organiser's console dashboard still loads", async () => {
    const { user, host } = await organiserCtx();
    await requestPublicUpgrade(host.id);
    const ctx = (await resolveHostContext(user, host.id))!;
    expect(ctx.host.status).toBe("pending");
    expect((await hostDashboard(ctx)).week).toBeDefined();
  });

  it("a pending organiser's public listing can't be approved", async () => {
    const { host, ctx: first } = await organiserCtx();
    const saved = await saveListing(first, privateInput("Went public") as never, true);
    await repo.listings.update(saved.id, { visibility: "public" });
    await requestPublicUpgrade(host.id);
    expect(await err(decideListing(saved.id, "approve"))).toMatchObject({ status: 409 });
  });
});

describe("private to public", () => {
  async function upgradedOrganiser() {
    const { user, host, ctx: first } = await organiserCtx();
    const saved = await saveListing(first, privateInput("Open mic") as never, true);
    await requestPublicUpgrade(host.id);
    await decideHost(host.id, "approved");
    const ctx = (await resolveHostContext(user, host.id))!;
    return { ctx, saved };
  }
  const publicInput = (title: string) => ({ ...privateInput(title), visibility: "public" as const, categoryId: "cat_meetups", templateId: "tpl_rsvp", areaId: "a_nagpur_dharampeth" });

  it("turning a live private listing public waits for review; the private version stays bookable", async () => {
    const { ctx, saved } = await upgradedOrganiser();
    const before = (await repo.listings.byId(saved.id))!;
    const res = await saveListing(ctx, publicInput("Open mic") as never, true, saved.id);
    expect(res).toMatchObject({ id: saved.id, status: "live", pendingReview: true });
    const after = (await repo.listings.byId(saved.id))!;
    expect(after).toMatchObject({ status: "live", visibility: "private", shareToken: before.shareToken });
    expect(await repo.revisions.pendingFor(saved.id)).not.toBeNull();
  });

  it("approving the revision makes the listing public", async () => {
    const { ctx, saved } = await upgradedOrganiser();
    await saveListing(ctx, publicInput("Open mic") as never, true, saved.id);
    await decideRevision(saved.id, "approve");
    expect(await repo.listings.byId(saved.id)).toMatchObject({ status: "live", visibility: "public", shareToken: null, categoryId: "cat_meetups" });
  });

  it("a public listing can't use the hidden private-event category", async () => {
    const { ctx, saved } = await upgradedOrganiser();
    const inPrivateCat = { ...publicInput("Open mic"), categoryId: "cat_private-event", templateId: "tpl_private_free" };
    // Neither as a new public listing nor by flipping the live private one.
    expect(await err(saveListing(ctx, inPrivateCat as never, true))).toMatchObject({ status: 400 });
    expect(await err(saveListing(ctx, inPrivateCat as never, true, saved.id))).toMatchObject({ status: 400 });
    expect(await repo.revisions.pendingFor(saved.id)).toBeNull();
  });

  it("a private-only edit of the same listing still applies straight away", async () => {
    const { ctx, saved } = await upgradedOrganiser();
    const res = await saveListing(ctx, privateInput("Open mic, renamed") as never, true, saved.id);
    expect(res.pendingReview).toBe(false);
    expect((await repo.listings.byId(saved.id))!.title).toBe("Open mic, renamed");
  });
});
