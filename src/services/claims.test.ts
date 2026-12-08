import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { City, Host, Place, User } from "@/contracts";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { saveCategory, saveCity } from "./admin";
import { adminClaims, approveClaim, claimPage, decideClaim, flushClaimNotifications, maskPhone, sendClaimOtp, submitClaimDocuments, suggestClaimableBrand, verifyClaimOtp } from "./claims";
import { ServiceError } from "./errors";
import { resolveHostContext } from "./host";
import { brandIsPublic } from "./places";
import { adminPlaces, bulkPlaces, hostEditPlace, mergeBrands, movePlace } from "./places-admin";

const now = setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

let city: City;
let admin: User;
let n = 0;
const mobile = () => `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
const sec = (s: number) => new Date(now.getTime() + s * 1000);
const PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% claim test\n").toString("base64")}`;

/** An unclaimed brand (as the importer makes them) with `count` places in Nagpur. */
async function brand(count = 1, patch: Partial<Host> = {}, placePatch: Partial<Place> = {}) {
  n++;
  const iso = now.toISOString();
  const host = await repo.hosts.insert({
    id: newId("h_t"), userId: null, type: "venue", slug: `claim-test-${n}-${Math.random().toString(36).slice(2, 6)}`, brandName: `Claimtest Kitchen ${n}`, cityId: city.id, bio: "",
    instagram: null, kycStatus: "none", status: "pending", since: "2026-01-01", contactName: "", contactPhone: "", email: null, website: null, gstin: null,
    expectedPerMonth: "", wantsPaid: false, documents: [], reviewNote: null, submittedAt: iso, mode: "marketplace", claimed: false, ...patch,
  });
  const places: Place[] = [];
  for (let i = 0; i < count; i++) {
    places.push(
      await repo.places.insert({
        id: newId("pl_t"), hostId: host.id, cityId: city.id, areaId: null, slug: `${host.slug}-loc-${i}`, name: `${host.brandName} ${i}`, type: "restaurant", address: `${i} Test Road`,
        postcode: "440010", lat: 21.14, lng: 79.08, phone: mobile(), website: null, email: null, instagram: null, openingHours: null, priceRange: null, cuisines: [], tags: [],
        media: [], description: null, venueId: null, status: "unverified", source: "fsq", fsqPlaceId: null, fsqCategories: ["Dining and Drinking > Restaurant"], fsqRefreshedAt: null,
        googlePlaceId: null, googleBusinessStatus: null, googleCheckedAt: null, createdAt: iso, updatedAt: iso, ...placePatch,
      }),
    );
  }
  return { host, places };
}

/** Send then verify, `t` seconds after the anchor (so cooldowns don't collide between tests). */
async function otpClaim(user: User, host: Host, place: Place, t = 0) {
  const sent = await sendClaimOtp(user, host.slug, place.id, `ip-${user.id}`, sec(t));
  expect(sent.devCode).toMatch(/^\d{6}$/);
  return verifyClaimOtp(user, host.slug, place.id, sent.devCode!, sec(t + 1));
}

beforeAll(async () => {
  city = (await repo.cities.bySlug("nagpur"))!;
  admin = await makeUser({ role: "admin" });
});
afterEach(() => vi.restoreAllMocks());

describe("claim page", () => {
  it("masks listed numbers and only offers OTP to mobiles", async () => {
    const { host } = await brand(2);
    const [a, b] = await repo.places.listByHost(host.id);
    await repo.places.update(b.id, { phone: "+917122345678" });
    const page = await claimPage(host.slug, await makeUser());
    expect(page.brand).toMatchObject({ slug: host.slug, claimed: false });
    const pa = page.places.find((p) => p.id === a.id)!;
    expect(pa.otp).toBe(true);
    expect(pa.phoneMasked).toBe(maskPhone(a.phone!));
    expect(pa.phoneMasked).not.toContain(a.phone!.slice(5, 9));
    expect(page.places.find((p) => p.id === b.id)!).toMatchObject({ otp: false, phoneMasked: "+91 71•••••678" });
    const sent = await err(sendClaimOtp(await makeUser(), host.slug, b.id, "ip-landline", now));
    expect(sent).toMatchObject({ status: 400, code: "landline" });
  });

  it("404s for unknown and retired brands", async () => {
    expect(await err(claimPage("no-such-brand", null))).toMatchObject({ status: 404 });
    const { host } = await brand(1, { status: "rejected" });
    expect(await err(claimPage(host.slug, null))).toMatchObject({ status: 404 });
  });
});

describe("OTP claim", () => {
  it("happy path: auto-approves, hands the brand over atomically and keeps every slug", async () => {
    const { host, places } = await brand(3);
    const hidden = places[2];
    await repo.places.update(hidden.id, { status: "hidden" });
    const user = await makeUser({ name: "Asha Owner" });
    const r = await otpClaim(user, host, places[0]);
    expect(r.approved).toBe(true);
    expect(r.claim).toMatchObject({ status: "approved", method: "otp", phoneUsed: places[0].phone, decidedBy: "system", userId: user.id });

    const h = (await repo.hosts.byId(host.id))!;
    expect(h).toMatchObject({ claimed: true, status: "approved", userId: user.id, slug: host.slug, contactName: "Asha Owner", contactPhone: user.phone });
    expect(brandIsPublic({ claimed: h.claimed!, status: h.status })).toBe(true);
    const members = await repo.members.listByHost(host.id);
    expect(members).toEqual([expect.objectContaining({ userId: user.id, role: "owner", status: "active", scope: null })]);
    const ctx = await resolveHostContext(user, host.id);
    expect(ctx).toMatchObject({ isOwner: true, host: { id: host.id, status: "approved" } });

    const after = await repo.places.listByHost(host.id, { includeHidden: true });
    expect(after.map((p) => p.slug).sort()).toEqual(places.map((p) => p.slug).sort());
    expect(after.find((p) => p.id === places[0].id)!.status).toBe("verified");
    expect(after.find((p) => p.id === hidden.id)!.status).toBe("hidden");

    // Now claimed: no more claims, and the code store is clean.
    expect(await err(sendClaimOtp(await makeUser(), host.slug, places[0].id, "ip-x", sec(100)))).toMatchObject({ status: 409, code: "already_claimed" });
    expect(await repo.otps.get(`claim:${user.id}:${host.id}`)).toBeNull();
    await flushClaimNotifications();
  });

  it("the console opens on the claimed brand even when an older application is still pending", async () => {
    const user = await makeUser();
    const { host: pendingApp } = await brand(0, { claimed: true, status: "pending", userId: user.id });
    await repo.members.insert({ id: newId("hm_t"), hostId: pendingApp.id, userId: user.id, phone: user.phone, name: null, role: "owner", status: "active", invitedBy: null, createdAt: new Date(now.getTime() - 86_400_000).toISOString(), scope: null });
    const { host, places } = await brand(1);
    await otpClaim(user, host, places[0], 5000);
    expect((await resolveHostContext(user))!.host.id).toBe(host.id);
    await flushClaimNotifications();
  });

  it("rejects a wrong code, locks after 5 tries and expires codes", async () => {
    const { host, places } = await brand(1);
    const user = await makeUser();
    const sent = await sendClaimOtp(user, host.slug, places[0].id, "ip-wrong", now);
    const wrong = String((Number(sent.devCode) + 1) % 1_000_000).padStart(6, "0");
    expect(await err(verifyClaimOtp(user, host.slug, places[0].id, wrong, sec(1)))).toMatchObject({ status: 400, code: "otp_invalid" });
    for (let i = 0; i < 3; i++) await err(verifyClaimOtp(user, host.slug, places[0].id, wrong, sec(2)));
    expect((await err(verifyClaimOtp(user, host.slug, places[0].id, wrong, sec(3))))?.message).toMatch(/Too many wrong attempts/);
    // Code is gone: even the right one fails now.
    expect(await err(verifyClaimOtp(user, host.slug, places[0].id, sent.devCode!, sec(4)))).toMatchObject({ code: "otp_expired" });
    expect(await repo.claims.listByHost(host.id)).toEqual([]);

    const again = await sendClaimOtp(user, host.slug, places[0].id, "ip-wrong", sec(60));
    expect(await err(verifyClaimOtp(user, host.slug, places[0].id, again.devCode!, sec(60 + 11 * 60)))).toMatchObject({ code: "otp_expired" });
    expect((await repo.hosts.byId(host.id))!.claimed).toBe(false);
  });

  it("a code is bound to the number it was sent to", async () => {
    const { host, places } = await brand(2);
    const user = await makeUser();
    const sent = await sendClaimOtp(user, host.slug, places[0].id, "ip-bind", now);
    expect(await err(verifyClaimOtp(user, host.slug, places[1].id, sent.devCode!, sec(1)))).toMatchObject({ code: "otp_invalid" });
  });

  it("rate-limits per person, per listed number and between sends", async () => {
    const { host, places } = await brand(1);
    const user = await makeUser();
    await sendClaimOtp(user, host.slug, places[0].id, "ip-rl", now);
    expect(await err(sendClaimOtp(user, host.slug, places[0].id, "ip-rl", sec(5)))).toMatchObject({ status: 429, code: "otp_cooldown" });

    // Per listed number: 3 an hour, whoever asks.
    const { host: h2, places: p2 } = await brand(1);
    for (let i = 0; i < 3; i++) await sendClaimOtp(await makeUser(), h2.slug, p2[0].id, `ip-phone-${i}`, sec(i));
    expect(await err(sendClaimOtp(await makeUser(), h2.slug, p2[0].id, "ip-phone-9", sec(10)))).toMatchObject({ status: 429, code: "rate_limited" });

    // Per person: 5 an hour across brands.
    const busy = await makeUser();
    for (let i = 0; i < 5; i++) {
      const b = await brand(1);
      await sendClaimOtp(busy, b.host.slug, b.places[0].id, "ip-busy", sec(i * 40));
    }
    const b6 = await brand(1);
    expect(await err(sendClaimOtp(busy, b6.host.slug, b6.places[0].id, "ip-busy", sec(400)))).toMatchObject({ status: 429, code: "rate_limited" });
  });

  it("more than 3 locations: verified, waits for an admin", async () => {
    const { host, places } = await brand(4);
    const user = await makeUser();
    const r = await otpClaim(user, host, places[1]);
    expect(r.approved).toBe(false);
    expect(r.claim).toMatchObject({ status: "verified" });
    expect(r.claim.notes).toMatch(/4 locations/);
    expect((await repo.hosts.byId(host.id))!).toMatchObject({ claimed: false, status: "pending", userId: null });
    expect((await adminClaims("open")).items.some((c) => c.id === r.claim.id)).toBe(true);

    const approved = await decideClaim(admin, r.claim.id, "approve");
    expect(approved).toMatchObject({ status: "approved", decidedBy: admin.id });
    expect((await repo.hosts.byId(host.id))!).toMatchObject({ claimed: true, status: "approved", userId: user.id });
  });

  it("competing claims go to review; approving one closes the others", async () => {
    const { host, places } = await brand(1);
    const first = await makeUser();
    const docs = await submitClaimDocuments(first, { brand: host.slug, documents: [{ kind: "gst", fileName: "gst.pdf", data: PDF }] }, now);
    expect(docs.status).toBe("pending");

    const second = await makeUser();
    const r = await otpClaim(second, host, places[0]);
    expect(r).toMatchObject({ approved: false, claim: { status: "verified" } });
    expect(r.claim.notes).toMatch(/Another person/);
    expect((await adminClaims("open")).items.find((c) => c.id === r.claim.id)!.competing).toBe(1);

    await decideClaim(admin, r.claim.id, "approve");
    expect((await repo.claims.byId(docs.id))!).toMatchObject({ status: "rejected", notes: expect.stringMatching(/another claim/i) });
    expect(await err(decideClaim(admin, docs.id, "approve"))).toMatchObject({ status: 409 });
    await flushClaimNotifications();
  });

  it("approval is all-or-nothing: a failure leaves the brand unclaimed and the claim open", async () => {
    const { host, places } = await brand(4);
    const user = await makeUser();
    const r = await otpClaim(user, host, places[0]);
    vi.spyOn(repo.places, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(approveClaim(r.claim.id, admin.id, null, now)).rejects.toThrow("disk full");
    expect((await repo.hosts.byId(host.id))!).toMatchObject({ claimed: false, status: "pending", userId: null });
    expect(await repo.members.listByHost(host.id)).toEqual([]);
    expect((await repo.claims.byId(r.claim.id))!.status).toBe("verified");
    vi.restoreAllMocks();
    await approveClaim(r.claim.id, admin.id, null, now);
    expect((await repo.hosts.byId(host.id))!).toMatchObject({ claimed: true, status: "approved" });
  });
});

describe("documents claim", () => {
  it("stores proof privately and waits for review; one open claim per person", async () => {
    const { host, places } = await brand(1);
    const user = await makeUser();
    const c = await submitClaimDocuments(user, { brand: host.slug, placeId: places[0].id, message: "I'm the owner", documents: [{ kind: "fssai", fileName: "fssai.pdf", data: PDF }] }, now);
    expect(c).toMatchObject({ status: "pending", method: "documents", placeId: places[0].id, message: "I'm the owner" });
    const media = (await repo.media.get(c.documents[0].mediaId))!;
    expect(media).toMatchObject({ private: true, ownerId: user.id, contentType: "application/pdf" });
    expect((await repo.hosts.byId(host.id))!.claimed).toBe(false);
    expect(await err(submitClaimDocuments(user, { brand: host.slug, documents: [{ kind: "gst", fileName: "g.pdf", data: PDF }] }, now))).toMatchObject({ status: 409, code: "claim_open" });
    expect(await err(submitClaimDocuments(user, { brand: host.slug, documents: [{ kind: "gst", fileName: "g.txt", data: "data:text/plain;base64,aGk=" }] }, now))).toMatchObject({ status: 409 });

    // The same person can still prove it by code; that approves and closes the documents claim.
    const r = await otpClaim(user, host, places[0]);
    expect(r.approved).toBe(true);
    expect((await repo.claims.byId(c.id))!.status).toBe("rejected");
    await flushClaimNotifications();
  });

  it("rejected claims need a note, leave the brand unclaimed and can be retried", async () => {
    const { host } = await brand(1);
    const user = await makeUser();
    const c = await submitClaimDocuments(user, { brand: host.slug, documents: [{ kind: "utility_bill", fileName: "bill.pdf", data: PDF }] }, now);
    expect(await err(decideClaim(admin, c.id, "reject"))).toMatchObject({ status: 400 });
    const rejected = await decideClaim(admin, c.id, "reject", "The bill is for a different address.");
    expect(rejected).toMatchObject({ status: "rejected", notes: "The bill is for a different address.", decidedBy: admin.id });
    expect((await repo.hosts.byId(host.id))!).toMatchObject({ claimed: false, status: "pending" });
    expect((await claimPage(host.slug, user)).myClaim).toMatchObject({ status: "rejected" });
    const retry = await submitClaimDocuments(user, { brand: host.slug, documents: [{ kind: "gst", fileName: "gst.pdf", data: PDF }] }, sec(10));
    expect(retry.status).toBe("pending");
    await flushClaimNotifications();
  });

  it("only superadmins decide claims", async () => {
    const { host } = await brand(1);
    const c = await submitClaimDocuments(await makeUser(), { brand: host.slug, documents: [{ kind: "gst", fileName: "gst.pdf", data: PDF }] }, now);
    expect(await err(decideClaim(await makeUser(), c.id, "approve"))).toMatchObject({ status: 403 });
    expect((await repo.claims.byId(c.id))!.status).toBe("pending");
  });
});

describe("host apply tie-in", () => {
  it("suggests an unclaimed brand whose name normalises the same in that city", async () => {
    const { host } = await brand(1, { brandName: "Zephyrine Bakehouse" });
    expect(await suggestClaimableBrand("The Zephyrine Bakehouse Pvt Ltd - Dharampeth", city.id)).toMatchObject({ slug: host.slug, name: "Zephyrine Bakehouse", locations: 1 });
    expect(await suggestClaimableBrand("Zephyrine Bakehouse", "c_mumbai")).toBeNull();
    expect(await suggestClaimableBrand("Cafe", city.id)).toBeNull();
    await repo.hosts.update(host.id, { status: "rejected" });
    expect(await suggestClaimableBrand("Zephyrine Bakehouse", city.id)).toBeNull();
  });
});

describe("admin places", () => {
  it("filters, bulk retypes / hides / verifies, and moves a place without changing its slug", async () => {
    const { host, places } = await brand(2, { brandName: "Quillfeather Gym" }, { type: "gym", fsqCategories: ["Retail > Bicycle Store"] });
    const found = await adminPlaces({ q: "quillfeather", city: "nagpur", type: "gym", claimed: "no" });
    expect(found.rows.map((r) => r.place.id).sort()).toEqual(places.map((p) => p.id).sort());
    expect(found.rows[0].place.fsqCategories).toEqual(["Retail > Bicycle Store"]);
    expect((await adminPlaces({ q: "quillfeather", claimed: "yes" })).total).toBe(0);

    expect(await bulkPlaces({ action: "retype", ids: places.map((p) => p.id), type: "sports" })).toEqual({ changed: 2 });
    expect(await bulkPlaces({ action: "hide", ids: [places[0].id] })).toEqual({ changed: 1 });
    expect((await repo.places.byId(places[0].id))!.status).toBe("hidden");
    expect((await adminPlaces({ q: "quillfeather", status: "hidden" })).total).toBe(1);
    await bulkPlaces({ action: "verify", ids: [places[1].id] });
    expect((await repo.places.byId(places[1].id))!).toMatchObject({ status: "verified", type: "sports" });

    const { host: other } = await brand(1);
    const moved = (await movePlace(places[1].id, other.slug))!;
    expect(moved).toMatchObject({ hostId: other.id, slug: places[1].slug });
    expect(await err(movePlace(places[1].id, other.slug))).toMatchObject({ status: 400 });
    // A host that isn't approved would hide the place: refused for moves and merges.
    const { host: applying } = await brand(0, { claimed: true, status: "pending" });
    expect(await err(movePlace(places[1].id, applying.slug))).toMatchObject({ status: 400 });
    expect(await err(mergeBrands(other.slug, applying.slug))).toMatchObject({ status: 409 });
    void host;
  });

  it("merges an unclaimed brand into another; never retires a claimed brand", async () => {
    const a = await brand(2);
    const b = await brand(1);
    const r = await mergeBrands(a.host.slug, b.host.slug);
    expect(r.moved).toBe(2);
    expect((await repo.places.listByHost(b.host.id)).length).toBe(3);
    expect((await repo.hosts.byId(a.host.id))!.status).toBe("rejected");
    expect((await repo.places.byId(a.places[0].id))!.slug).toBe(a.places[0].slug);

    // Into a claimed brand: places become verified.
    const owned = await brand(1);
    await otpClaim(await makeUser(), owned.host, owned.places[0], 1000);
    const c = await brand(1);
    await mergeBrands(c.host.slug, owned.host.slug);
    expect((await repo.places.byId(c.places[0].id))!).toMatchObject({ hostId: owned.host.id, status: "verified" });

    // A claimed brand can't be the one retired, and two claimed brands can't merge.
    const owned2 = await brand(1);
    await otpClaim(await makeUser(), owned2.host, owned2.places[0], 2000);
    expect(await err(mergeBrands(owned.host.slug, owned2.host.slug))).toMatchObject({ status: 409, message: expect.stringMatching(/Two claimed/) });
    const d = await brand(1);
    expect(await err(mergeBrands(owned.host.slug, d.host.slug))).toMatchObject({ status: 409 });
    expect(await err(mergeBrands(d.host.slug, d.host.slug))).toMatchObject({ status: 400 });

    // Open claims block a merge.
    const e = await brand(1);
    await submitClaimDocuments(await makeUser(), { brand: e.host.slug, documents: [{ kind: "gst", fileName: "gst.pdf", data: PDF }] }, now);
    expect(await err(mergeBrands(e.host.slug, d.host.slug))).toMatchObject({ status: 409 });
    await flushClaimNotifications();
  });

  it("owners edit their own locations through the host console, nobody else's", async () => {
    const { host, places } = await brand(1);
    const user = await makeUser();
    await otpClaim(user, host, places[0], 3000);
    const ctx = (await resolveHostContext(user, host.id))!;
    const saved = (await hostEditPlace(ctx, places[0].id, { name: "Claimtest Kitchen Sadar", phone: "+919823012345", priceRange: 2, cuisines: ["Thali"], openingHours: [{ day: 1, opens: "11:00", closes: "23:00" }] }))!;
    expect(saved).toMatchObject({ name: "Claimtest Kitchen Sadar", priceRange: 2, cuisines: ["Thali"], slug: places[0].slug, type: "restaurant" });
    const { places: others } = await brand(1);
    expect(await err(hostEditPlace(ctx, others[0].id, { name: "Mine now" }))).toMatchObject({ status: 404 });
    await flushClaimNotifications();
  });
});

describe("reserved slugs", () => {
  it("claim can't be a city; p and places can't be top-level categories", async () => {
    expect(await err(saveCity({ name: "Claim", slug: "claim", state: "MH", lat: 21, lng: 79, tagline: "", active: false }))).toMatchObject({ status: 400 });
    for (const slug of ["p", "places"]) expect(await err(saveCategory({ name: "Places", slug, parentId: null, icon: "map" } as Parameters<typeof saveCategory>[0]))).toMatchObject({ status: 400 });
  });
});
