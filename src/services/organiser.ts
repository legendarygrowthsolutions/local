
import "server-only";
import type { Host } from "@/contracts";
import { repo } from "@/repositories";
import { newId } from "@/lib/crypto";
import { newShareToken } from "@/lib/share-token";
import { hostSlugFrom } from "@/lib/slug";
import { todayIST } from "@/lib/time";
import { badRequest, conflict, notFound } from "./errors";
import { memberships, inScope, forbidden, type HostContext } from "./host";

const NAGPUR_CITY_ID = "c_nagpur";

async function freeSlug(base: string): Promise<string> {
  let slug = base;
  let n = 2;
  while (await repo.hosts.bySlug(slug)) slug = `${base}-${n++}`;
  return slug;
}

/** Standalone hosts run private events only; they never appear on the marketplace unless upgraded. */
export function isStandalone(h: Host): boolean {
  return h.mode === "standalone";
}

/** Marketplace hosts list publicly once approved. Standalone hosts never list publicly. */
export function canListPublic(host: Host): boolean {
  return host.status === "approved" && host.mode === "marketplace";
}

/** Private-event operations are open to approved hosts and to standalone hosts waiting on a public upgrade. */
export function canOperate(host: Host): boolean {
  return host.status === "approved" || (isStandalone(host) && host.status === "pending");
}

/** Self-serve sign-up: creates an approved organiser host, or returns the user's existing host. */
export async function startOrganiser(userId: string, input: { brandName: string; cityId?: string }): Promise<Host> {
  const existing = await memberships(userId);
  if (existing.length) return existing[0].host;

  const brandName = input.brandName.trim();
  if (brandName.length < 2 || brandName.length > 60) throw badRequest("Enter your brand or organiser name");
  const cityId = input.cityId ?? NAGPUR_CITY_ID;
  if (!(await repo.cities.list()).some((c) => c.id === cityId)) throw badRequest("Choose an active city");

  const user = await repo.users.byId(userId);
  if (!user) throw notFound("User not found");

  const now = new Date().toISOString();
  const slug = await freeSlug(hostSlugFrom(brandName));
  const host = await repo.hosts.insert({
    id: newId("h"),
    userId,
    slug,
    since: todayIST().slice(0, 7) + "-01",
    type: "organiser",
    mode: "standalone",
    brandName,
    cityId,
    bio: "",
    instagram: null,
    contactName: brandName,
    contactPhone: user.phone,
    email: null,
    website: null,
    gstin: null,
    expectedPerMonth: "1–2",
    wantsPaid: false,
    documents: [],
    kycStatus: "none",
    status: "approved",
    reviewNote: null,
    submittedAt: now,
  });
  await repo.members.insert({
    id: newId("hm"),
    hostId: host.id,
    userId,
    phone: user.phone,
    name: user.name,
    role: "owner",
    status: "active",
    invitedBy: null,
    createdAt: now,
    scope: null,
  });
  return host;
}

/** An organiser asks to list publicly. The host goes back to pending; private operations keep working. */
export async function requestPublicUpgrade(hostId: string): Promise<Host> {
  const host = await repo.hosts.byId(hostId);
  if (!host) throw notFound("Host not found");
  if (!isStandalone(host)) throw conflict("This host already lists publicly");
  const updated = await repo.hosts.update(hostId, { status: "pending", reviewNote: null, submittedAt: new Date().toISOString() });
  if (!updated) throw notFound("Host not found");
  return updated;
}

/** Rotates a private listing's share link. Owner or in-scope operator only; the listing must be private. */
export async function regenerateShareToken(ctx: HostContext, listingId: string): Promise<string> {
  if (!canOperate(ctx.host)) throw forbidden("This host cannot change share links");
  const listing = await repo.listings.byId(listingId);
  if (!listing || listing.hostId !== ctx.host.id || !inScope(ctx, listingId)) throw notFound("Listing not found");
  if (listing.visibility !== "private") throw badRequest("Only private listings have a share link");
  const token = newShareToken();
  await repo.listings.update(listingId, { shareToken: token });
  return token;
}
