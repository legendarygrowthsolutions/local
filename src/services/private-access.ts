import "server-only";
import type { Listing } from "@/contracts";
import { config } from "@/lib/config";
import { hmac, safeEqual } from "@/lib/crypto";
import { hashPassword, verifyPassword } from "@/lib/password";
import { repo } from "@/repositories";
import { badRequest, notFound, ServiceError } from "./errors";
import { forbidden, inScope, type HostContext } from "./host";
import { canOperate } from "./organiser";
import { rateLimit } from "./rate-limit";

/**
 * Password on a private event's share link.
 *
 * The link alone opens the event unless the organiser sets a password. A guest who enters it gets
 * an "unlock proof": an HMAC over the listing id and the current password hash. The page stores it
 * in an httpOnly cookie (see lib/private-unlock.ts) and every server path that serves or books a
 * private event checks it. Changing or removing the password changes the hash, so old proofs stop
 * working.
 */

export const PASSWORD_MIN = 4;
export const PASSWORD_MAX = 64;
export const UNLOCK_TRIES = 30;

const proofFor = (listingId: string, hash: string) => hmac(config.authSecret(), `x-unlock:${listingId}:${hash}`);

/** True when the listing has no password, or `proof` matches its current one. */
export async function isUnlocked(listing: Pick<Listing, "id" | "hasPassword">, proof: string | null | undefined): Promise<boolean> {
  if (!listing.hasPassword) return true;
  if (!proof) return false;
  const hash = await repo.listings.passwordHash(listing.id);
  return !hash || safeEqual(proof, proofFor(listing.id, hash));
}

export function passwordRequired() {
  return new ServiceError(403, "password_required", "Enter the event password to continue.");
}

/**
 * Checks a guest's password for the private event behind `token`. Returns the proof to store.
 * Every try counts, right or wrong (the limiter can only count hits), so the limit is generous:
 * guests at one venue or office often share an address. 30 tries per event and address every ten minutes.
 */
export async function unlockWithPassword(token: string, password: string, ip: string, now = new Date()): Promise<{ listingId: string; proof: string }> {
  const listing = await repo.listings.byShareToken(token);
  if (!listing || listing.visibility !== "private" || listing.status !== "live") throw notFound("Event not found");
  await rateLimit(`xpass:${listing.id}:${ip}`, UNLOCK_TRIES, 10 * 60_000, "Too many tries. Please wait a few minutes and try again.", now);
  const hash = await repo.listings.passwordHash(listing.id);
  if (!hash) return { listingId: listing.id, proof: "" };
  if (!password || password.length > PASSWORD_MAX || !verifyPassword(password, hash)) throw badRequest("That password isn't right. Check with the organiser.", "wrong_password");
  return { listingId: listing.id, proof: proofFor(listing.id, hash) };
}

/** Sets (or with null, removes) the password on a private listing's share link. Same access as rotating the link. */
export async function setListingPassword(ctx: HostContext, listingId: string, password: string | null): Promise<{ hasPassword: boolean }> {
  if (!canOperate(ctx.host)) throw forbidden("This host cannot change share links");
  const listing = await repo.listings.byId(listingId);
  if (!listing || listing.hostId !== ctx.host.id || !inScope(ctx, listingId)) throw notFound("Listing not found");
  if (listing.visibility !== "private") throw badRequest("Only private events can have a password");
  if (password === null) {
    await repo.listings.setPasswordHash(listingId, null);
    return { hasPassword: false };
  }
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) throw badRequest(`Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
  await repo.listings.setPasswordHash(listingId, hashPassword(password));
  return { hasPassword: true };
}
