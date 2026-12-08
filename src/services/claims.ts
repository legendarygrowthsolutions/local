import "server-only";
import type { ClaimDocument, ClaimDocumentsInput, Host, Place, PlaceClaim, User } from "@/contracts";
import { CLAIM_DOC_LABELS } from "@/contracts";
import { config } from "@/lib/config";
import { hmac, newId, randomDigits, safeEqual } from "@/lib/crypto";
import { isGenericName, normaliseBrandName } from "@/lib/places";
import { deliverMessage, type MessageKind } from "@/lib/providers/messaging";
import { deliverOtp, smsProvider } from "@/lib/providers/sms";
import { repo } from "@/repositories";
import { badRequest, conflict, notFound, ServiceError } from "./errors";
import { storeDocument } from "./media";
import { brandClaimable } from "./places";
import { rateLimit } from "./rate-limit";

/**
 * Claiming a business: a signed-in person takes over an unclaimed brand: a host imported from place
 * data (`claimed = 0`, no members), or an imported host that's `claimed = 1` only so discovery lists
 * its venues (KheloMore venue hosts, CLI-imported organisers) with no userId and no members. Both are
 * `brandClaimable` (services/places.ts); approving sets userId + an owner member, which ends it.
 *
 * State machine (`place_claims.status`):
 *
 *   OTP to a listed mobile ──right code──► verified ──auto──► approved
 *                                             │  (brand has > 3 locations, or someone else has a
 *                                             │   claim open for it → stays verified for an admin)
 *                                             ├──admin approve──► approved
 *                                             └──admin reject───► rejected
 *   Documents uploaded ──► pending ──admin approve──► approved
 *                                 └──admin reject───► rejected
 *
 * A claim row is only written once there's proof (a right code, or documents). Approving one is a
 * single transaction: the brand becomes `claimed = 1` AND `status = approved` together (a claimed
 * brand that isn't approved would 404), the claimant becomes its owner exactly like an approved
 * apply-flow host (host.userId + an active owner member), slugs never change, and the brand's
 * unverified places become verified. Every other open claim on that brand is closed as rejected.
 */

export const AUTO_APPROVE_MAX_LOCATIONS = 3;
const OPEN: PlaceClaim["status"][] = ["pending", "verified"];
const isOpen = (c: PlaceClaim) => OPEN.includes(c.status);

/** Same lifetime as login codes (the SMS text says 5 minutes). */
const OTP_TTL_MS = 5 * 60_000;
const RESEND_SEC = 30;
const MAX_ATTEMPTS = 5;
const HOUR = 60 * 60_000;

/**
 * Landline number ranges that look like mobiles (STD codes starting 6–8 overlap the mobile range):
 * Nagpur 0712-xxxxxxx and Bengaluru 080-2/3/4/6xxxxxxx. Extend when launching a city whose STD code
 * starts with 6, 7 or 8. A landline that slips through just never gets the text (documents still work).
 */
const LANDLINE_PREFIXES = ["712", "802", "803", "804", "806"];

/** Only mobiles can receive an SMS code; landlines can't. */
export const isIndianMobile = (e164: string | null | undefined): e164 is string =>
  !!e164 && /^\+91[6-9]\d{9}$/.test(e164) && !LANDLINE_PREFIXES.some((p) => e164.startsWith(`+91${p}`));

/** "+917122345678" → "+91 71•••••678". Never send a full listed number to the browser. */
export function maskPhone(e164: string): string {
  const d = e164.replace(/^\+91/, "");
  return `+91 ${d.slice(0, 2)}${"•".repeat(Math.max(0, d.length - 5))}${d.slice(-3)}`;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/** An unclaimed, still-public brand (see `brandClaimable`), or a 404/409. */
async function claimableBrand(slug: string): Promise<Host> {
  const h = await repo.hosts.bySlug(slug);
  if (!h || (h.claimed === false && h.status === "rejected")) throw notFound("Business not found");
  if (!(await brandClaimable(h))) throw conflict("This business has already been claimed", "already_claimed");
  return h;
}

async function brandPlace(host: Host, placeId: string): Promise<Place> {
  const p = await repo.places.byId(placeId);
  if (!p || p.hostId !== host.id || p.status === "hidden") throw notFound("Location not found");
  return p;
}

/**
 * Everything the `/claim/<brand>` page shows. Works signed out too (`user` null). Listed numbers are
 * masked; a location can be used for the OTP path only when its number is a mobile.
 */
export async function claimPage(brandSlug: string, user: User | null) {
  const host = await repo.hosts.bySlug(brandSlug);
  if (!host || (host.claimed === false && host.status === "rejected")) throw notFound("Business not found");
  const claimed = !(await brandClaimable(host));
  const [places, cities, mine] = await Promise.all([
    repo.places.listByHost(host.id),
    repo.cities.listAll(),
    user ? repo.claims.listByUser(user.id) : Promise.resolve([] as PlaceClaim[]),
  ]);
  const areaNames = new Map<string, string>();
  for (const cityId of new Set(places.map((p) => p.cityId))) for (const a of await repo.areas.listByCity(cityId)) areaNames.set(a.id, a.name);
  const isOwner = claimed && !!user && (await repo.members.listByUser(user.id)).some((m) => m.hostId === host.id);
  const myClaims = mine.filter((c) => c.hostId === host.id);
  return {
    brand: { id: host.id, slug: host.slug, name: host.brandName, claimed },
    isOwner,
    places: places.map((p) => ({
      id: p.id,
      name: p.name,
      address: p.address,
      area: p.areaId ? areaNames.get(p.areaId) ?? null : null,
      city: cities.find((c) => c.id === p.cityId)?.name ?? "",
      phoneMasked: p.phone ? maskPhone(p.phone) : null,
      otp: isIndianMobile(p.phone),
    })),
    /** This person's latest claim on this brand, if any. */
    myClaim: myClaims[0] ? { id: myClaims[0].id, status: myClaims[0].status, method: myClaims[0].method, notes: myClaims[0].notes, createdAt: myClaims[0].createdAt } : null,
    otpAvailable: smsProvider() !== "none",
  };
}
export type ClaimPageData = Awaited<ReturnType<typeof claimPage>>;

// ---------------------------------------------------------------------------
// OTP path
// ---------------------------------------------------------------------------

const otpKey = (userId: string, hostId: string) => `claim:${userId}:${hostId}`;
const hashCode = (userId: string, hostId: string, phone: string, code: string) => hmac(config.authSecret(), `claim:${userId}:${hostId}:${phone}:${code}`);

/**
 * Send a code to one of the brand's listed mobile numbers. Reuses the login code store (`otp_codes`,
 * keyed per person + brand so it never collides with a login code) and SMS provider. Limits: 30 s
 * between sends, 5 an hour per person, 10 an hour per brand, 3 an hour per listed number, 10 an
 * hour per IP, plus the platform-wide OTP cap.
 */
export async function sendClaimOtp(user: User, brandSlug: string, placeId: string, ip: string, now = new Date()) {
  const host = await claimableBrand(brandSlug);
  const place = await brandPlace(host, placeId);
  if (!place.phone) throw badRequest("This location has no listed number. Upload documents instead.", "no_phone");
  if (!isIndianMobile(place.phone)) throw badRequest("This location's listed number is a landline and can't get a text. Pick another location or upload documents.", "landline");
  const provider = smsProvider();
  if (provider === "none") throw new ServiceError(503, "otp_unavailable", "Codes by SMS aren't available right now. Upload documents instead.");
  await assertNoOpenClaim(user, host, "otp");

  const key = otpKey(user.id, host.id);
  const prev = await repo.otps.get(key);
  if (prev) {
    const wait = RESEND_SEC - Math.floor((now.getTime() - new Date(prev.sentAt).getTime()) / 1000);
    if (wait > 0) throw new ServiceError(429, "otp_cooldown", `Please wait ${wait}s before asking for another code`, { retryAfter: wait });
  }
  await rateLimit(`claim-otp:user:${user.id}`, 5, HOUR, "Too many codes requested. Try again in an hour, or upload documents.", now);
  await rateLimit(`claim-otp:brand:${host.id}`, 10, HOUR, "Too many codes requested for this business. Try again later, or upload documents.", now);
  await rateLimit(`claim-otp:phone:${place.phone}`, 3, HOUR, "Too many codes sent to this number. Try again in an hour.", now);
  await rateLimit(`claim-otp:ip:${ip}`, 10, HOUR, "Too many codes requested. Try again later.", now);
  await rateLimit("otp:global", config.otpGlobalHourlyCap, HOUR, "Codes by SMS are busy right now. Please try again in a few minutes.", now);

  const code = randomDigits(6);
  await repo.otps.put(key, { codeHash: hashCode(user.id, host.id, place.phone, code), expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(), attempts: 0, sentAt: now.toISOString() });
  try {
    await deliverOtp(provider, place.phone.slice(3), code, "sms");
  } catch (e) {
    await repo.otps.remove(key);
    throw e;
  }
  return { sent: true, to: maskPhone(place.phone), resendInSec: RESEND_SEC, ...(provider === "dev" ? { devCode: code } : {}) };
}

/**
 * Check the code. A right code writes a `verified` claim, then approves it straight away when the
 * brand has at most 3 locations and nobody else has a claim open; otherwise it waits for an admin.
 */
export async function verifyClaimOtp(user: User, brandSlug: string, placeId: string, code: string, now = new Date()) {
  await rateLimit(`claim-verify:user:${user.id}`, 10, 15 * 60_000, "Too many attempts. Try again in a few minutes.", now);
  const host = await claimableBrand(brandSlug);
  const place = await brandPlace(host, placeId);
  const key = otpKey(user.id, host.id);
  const rec = await repo.otps.get(key);
  if (!rec || new Date(rec.expiresAt).getTime() < now.getTime()) throw badRequest("That code has expired. Ask for a new one.", "otp_expired");
  if (!(await repo.otps.reserveAttempt(key, MAX_ATTEMPTS))) {
    await repo.otps.remove(key);
    throw badRequest("Too many wrong attempts. Ask for a new code.", "otp_locked");
  }
  if (!place.phone || !safeEqual(rec.codeHash, hashCode(user.id, host.id, place.phone, code))) {
    const last = rec.attempts + 1 >= MAX_ATTEMPTS;
    if (last) await repo.otps.remove(key);
    throw badRequest(last ? "Too many wrong attempts. Ask for a new code." : "That code didn't match. Try again.", "otp_invalid");
  }
  await repo.otps.remove(key);

  const [places, claims] = await Promise.all([repo.places.listByHost(host.id, { includeHidden: true }), repo.claims.listByHost(host.id)]);
  const others = claims.filter((c) => c.userId !== user.id && (isOpen(c) || c.status === "approved"));
  const reasons: string[] = [];
  if (places.length > AUTO_APPROVE_MAX_LOCATIONS) reasons.push(`The business has ${places.length} locations`);
  if (others.length) reasons.push(`${others.length === 1 ? "Another person has" : `${others.length} other people have`} a claim open for it`);
  const iso = now.toISOString();
  const claim = await repo.claims.insert({
    id: newId("clm"),
    hostId: host.id,
    userId: user.id,
    placeId: place.id,
    method: "otp",
    phoneUsed: place.phone,
    status: "verified",
    message: null,
    notes: reasons.length ? `Needs review: ${reasons.join("; ")}.` : null,
    documents: [],
    createdAt: iso,
    updatedAt: iso,
    decidedAt: null,
    decidedBy: null,
  });
  if (reasons.length) return { claim, approved: false, hostId: host.id };
  const approved = await approveClaim(claim.id, "system", null, now);
  return { claim: approved, approved: true, hostId: host.id };
}

// ---------------------------------------------------------------------------
// Documents path
// ---------------------------------------------------------------------------

/** Upload proof for an admin to review. Stored privately (the uploader and superadmins can open them). */
export async function submitClaimDocuments(user: User, input: ClaimDocumentsInput, now = new Date()) {
  const host = await claimableBrand(input.brand);
  const place = input.placeId ? await brandPlace(host, input.placeId) : null;
  await assertNoOpenClaim(user, host, "documents");
  await rateLimit(`claim-docs:user:${user.id}`, 5, 24 * HOUR, "Too many claims today. Try again tomorrow.", now);
  const documents: ClaimDocument[] = [];
  for (const d of input.documents) documents.push({ kind: d.kind, fileName: d.fileName, mediaId: await storeDocument(user.id, d.data) });
  const iso = now.toISOString();
  return repo.claims.insert({
    id: newId("clm"),
    hostId: host.id,
    userId: user.id,
    placeId: place?.id ?? null,
    method: "documents",
    phoneUsed: null,
    status: "pending",
    message: input.message || null,
    notes: null,
    documents,
    createdAt: iso,
    updatedAt: iso,
    decidedAt: null,
    decidedBy: null,
  });
}

/**
 * One open claim per person per brand. An OTP claim may still be made while the same person's
 * documents claim waits (a right code is stronger proof); approving either closes the other.
 */
async function assertNoOpenClaim(user: User, host: Host, method: PlaceClaim["method"]) {
  const mine = (await repo.claims.listByHost(host.id)).filter((c) => c.userId === user.id && isOpen(c));
  if (mine.some((c) => method === "documents" || c.method === "otp")) throw conflict("You already have a claim for this business in review", "claim_open");
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

/**
 * Approve an open claim, atomically: brand claimed + approved, claimant owner, places verified,
 * other open claims closed. `by` = admin user id or "system".
 */
export async function approveClaim(claimId: string, by: string, note: string | null, now = new Date()): Promise<PlaceClaim> {
  const iso = now.toISOString();
  const result = await repo.transaction(async () => {
    const claim = await repo.claims.byId(claimId);
    if (!claim) throw notFound("Claim not found");
    if (!isOpen(claim)) throw conflict(`This claim is already ${claim.status}`);
    const host = await repo.hosts.byId(claim.hostId);
    if (!host) throw notFound("Business not found");
    // Re-checked inside the transaction: someone may have been made a member since the claim was filed.
    if (!(await brandClaimable(host))) throw conflict("This business has already been claimed", "already_claimed");
    const user = await repo.users.byId(claim.userId);
    if (!user) throw notFound("The person who made this claim no longer exists");

    // Exactly what an approved apply-flow host has: userId, contact, an active owner member.
    await repo.hosts.update(host.id, {
      claimed: true,
      status: "approved",
      userId: user.id,
      contactName: user.name ?? "",
      contactPhone: user.phone,
      reviewNote: null,
      submittedAt: iso,
    });
    const members = await repo.members.listByHost(host.id);
    const existing = members.find((m) => m.userId === user.id || m.phone === user.phone);
    if (existing) await repo.members.update(existing.id, { userId: user.id, role: "owner", status: "active", scope: null });
    else await repo.members.insert({ id: newId("hm"), hostId: host.id, userId: user.id, phone: user.phone, name: user.name, role: "owner", status: "active", invitedBy: null, createdAt: iso, scope: null });

    // Slugs stay as they are; only the status moves.
    for (const p of await repo.places.listByHost(host.id, { includeHidden: true })) {
      if (p.status === "unverified") await repo.places.update(p.id, { status: "verified", updatedAt: iso });
    }
    const approved = (await repo.claims.update(claim.id, { status: "approved", notes: note ?? claim.notes, decidedAt: iso, decidedBy: by, updatedAt: iso }))!;
    const closed: PlaceClaim[] = [];
    for (const c of await repo.claims.listByHost(host.id)) {
      if (c.id === claim.id || !isOpen(c)) continue;
      const note = c.userId === user.id ? "Closed: your other claim for this business was approved." : "Closed: another claim for this business was approved.";
      closed.push((await repo.claims.update(c.id, { status: "rejected", notes: note, decidedAt: iso, decidedBy: by, updatedAt: iso }))!);
    }
    return { approved, closed, brandName: host.brandName, phone: user.phone };
  });
  notify(result.phone, "claim_approved", result.approved.id, result.brandName);
  for (const c of result.closed) {
    if (c.userId === result.approved.userId) continue;
    const u = await repo.users.byId(c.userId);
    if (u) notify(u.phone, "claim_rejected", c.id, result.brandName, "Another claim for this business was approved.");
  }
  return result.approved;
}

export async function rejectClaim(claimId: string, by: string, note: string, now = new Date()): Promise<PlaceClaim> {
  if (!note.trim()) throw badRequest("Add a note so the person knows why");
  const claim = await repo.claims.byId(claimId);
  if (!claim) throw notFound("Claim not found");
  if (!isOpen(claim)) throw conflict(`This claim is already ${claim.status}`);
  const iso = now.toISOString();
  const out = (await repo.claims.update(claimId, { status: "rejected", notes: note.trim(), decidedAt: iso, decidedBy: by, updatedAt: iso }))!;
  const [host, user] = await Promise.all([repo.hosts.byId(claim.hostId), repo.users.byId(claim.userId)]);
  if (host && user) notify(user.phone, "claim_rejected", claimId, host.brandName, note.trim());
  return out;
}

/** Admin decision on a claim in the queue. */
export async function decideClaim(admin: User, claimId: string, decision: "approve" | "reject", note?: string, now = new Date()) {
  if (admin.role !== "admin") throw new ServiceError(403, "forbidden", "Superadmins only");
  return decision === "approve" ? approveClaim(claimId, admin.id, note?.trim() || null, now) : rejectClaim(claimId, admin.id, note ?? "", now);
}

/** Pending sends (so tests can wait for them). */
const pending = new Set<Promise<unknown>>();
export const flushClaimNotifications = () => Promise.allSettled([...pending]);

/** Fire and forget: a provider outage never undoes a decision. */
function notify(phone: string, kind: Extract<MessageKind, "claim_approved" | "claim_rejected">, claimId: string, brandName: string, change?: string) {
  if (!/^[6-9]\d{9}$/.test(phone)) return;
  const code = claimId.replace(/^clm_/, "").slice(0, 8).toUpperCase();
  const p = deliverMessage(phone, kind, { title: brandName, venue: "", when: "", code, change }, "sms").catch((e) => console.error("[claims] notify", kind, e));
  pending.add(p);
  void p.finally(() => pending.delete(p));
}

// ---------------------------------------------------------------------------
// Admin queue
// ---------------------------------------------------------------------------

export type ClaimTab = "open" | "approved" | "rejected";

export async function adminClaims(tab: ClaimTab = "open") {
  const statuses: PlaceClaim["status"][] = tab === "open" ? OPEN : [tab];
  const [claims, openAll] = await Promise.all([repo.claims.listByStatus(statuses), tab === "open" ? Promise.resolve(null) : repo.claims.listByStatus(OPEN)]);
  const list = tab === "open" ? claims : [...claims].reverse().slice(0, 200);
  const cities = await repo.cities.listAll();
  const hostIds = [...new Set(list.map((c) => c.hostId))];
  const hosts = new Map((await Promise.all(hostIds.map((id) => repo.hosts.byId(id)))).filter((h): h is Host => !!h).map((h) => [h.id, h]));
  const places = new Map(await Promise.all(hostIds.map(async (id) => [id, await repo.places.listByHost(id, { includeHidden: true })] as const)));
  const users = new Map((await Promise.all([...new Set(list.map((c) => c.userId))].map((id) => repo.users.byId(id)))).filter((u): u is User => !!u).map((u) => [u.id, u]));
  const items = list.map((c) => {
    const h = hosts.get(c.hostId);
    const ps = places.get(c.hostId) ?? [];
    const u = users.get(c.userId);
    return {
      ...c,
      brand: h ? { id: h.id, slug: h.slug, name: h.brandName, claimed: h.claimed !== false, status: h.status } : null,
      places: ps.map((p) => ({ id: p.id, name: p.name, address: p.address, phone: p.phone, status: p.status, city: cities.find((x) => x.id === p.cityId)?.name ?? "", picked: p.id === c.placeId })),
      user: u ? { id: u.id, name: u.name, phone: u.phone } : null,
      documents: c.documents.map((d) => ({ ...d, label: CLAIM_DOC_LABELS[d.kind] ?? d.kind })),
      /** Other open claims on the same brand. */
      competing: (tab === "open" ? claims : openAll ?? []).filter((x) => x.hostId === c.hostId && x.id !== c.id && isOpen(x)).length,
    };
  });
  return { items, openCount: tab === "open" ? claims.length : (openAll ?? []).length };
}

// ---------------------------------------------------------------------------
// Apply-flow tie-in
// ---------------------------------------------------------------------------

/**
 * An unclaimed, public brand in this city whose name normalises to the same thing as `brandName`
 * ("Cafe Coffee Day - Dharampeth" ≈ "Café Coffee Day"), so the host apply form can say "Is this your
 * business? Claim it" instead of creating a duplicate. Null when nothing matches or the name is generic.
 */
export async function suggestClaimableBrand(brandName: string, cityId: string) {
  const areas = (await repo.areas.listByCity(cityId)).map((a) => a.name);
  const want = normaliseBrandName(brandName, areas);
  if (!want || isGenericName(want)) return null;
  const match = (await repo.hosts.brandSummaries()).find((b) => !b.claimed && b.status !== "rejected" && b.cityId === cityId && normaliseBrandName(b.brandName, areas) === want);
  if (!match) return null;
  const places = await repo.places.listByHost(match.id);
  if (!places.length) return null;
  return { slug: match.slug, name: match.brandName, locations: places.length };
}
