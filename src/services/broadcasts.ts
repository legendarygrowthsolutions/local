import "server-only";
import { BroadcastInputSchema, type BroadcastAudience, type BroadcastInput, type User } from "@/contracts";
import { repo } from "@/repositories";
import type { AudienceMember, BroadcastRecord, InboxItem } from "@/repositories/types";
import { newId } from "@/lib/crypto";
import { ServiceError } from "./errors";

/**
 * Admin broadcasts (/admin/broadcasts): a title, message and optional link sent to the in-app inbox of
 * everyone in an audience. In-app only for now: no SMS / WhatsApp, so no template approval or cost.
 *
 * Who is left out:
 * - placeholder accounts that aren't a real person (walk-in guests recorded without a number);
 * - for "promo" broadcasts, everyone who hasn't switched "Offers and picks" on (it is off by default).
 */

const isMobile = (p: string) => /^[6-9]\d{9}$/.test(p);

function assertAdmin(u: User) {
  if (u.role !== "admin") throw new ServiceError(403, "forbidden", "Superadmins only");
}

function reachable(members: AudienceMember[], kind: BroadcastInput["kind"]) {
  const people = members.filter((m) => isMobile(m.phone));
  const out = kind === "promo" ? people.filter((m) => m.offers) : people;
  return { people: people.length, recipients: out };
}

export interface AudiencePreview {
  label: string;
  /** People in the audience. */
  total: number;
  /** How many inboxes the message will reach. */
  reach: number;
  /** Left out because "Offers and picks" is off (promos only). */
  optedOut: number;
}

export async function previewAudience(admin: User, audience: BroadcastAudience, kind: BroadcastInput["kind"], now = new Date()): Promise<AudiencePreview> {
  assertAdmin(admin);
  const members = await repo.broadcasts.audience(audience, now.toISOString());
  const { people, recipients } = reachable(members, kind);
  return { label: await audienceLabel(audience), total: people, reach: recipients.length, optedOut: people - recipients.length };
}

export async function sendBroadcast(admin: User, raw: BroadcastInput, now = new Date()): Promise<BroadcastRecord> {
  assertAdmin(admin);
  const input = BroadcastInputSchema.parse(raw);
  const members = await repo.broadcasts.audience(input.audience, now.toISOString());
  const { recipients } = reachable(members, input.kind);
  if (!recipients.length) throw new ServiceError(422, "empty_audience", "Nobody in this audience can receive it. Pick a wider audience.");

  const id = newId("bc");
  const at = now.toISOString();
  const rows: InboxItem[] = recipients.map((m) => ({
    id: newId("inb"),
    userId: m.id,
    kind: input.kind === "promo" ? "promo" : "broadcast",
    dedupeKey: `bc:${id}`,
    title: input.title,
    body: input.body || null,
    href: input.href,
    bookingId: null,
    readAt: null,
    createdAt: at,
  }));
  await repo.inbox.insertMany(rows);
  const rec: BroadcastRecord = {
    id,
    kind: input.kind,
    title: input.title,
    body: input.body || null,
    href: input.href,
    audience: input.audience,
    audienceLabel: (await audienceLabel(input.audience)).slice(0, 255),
    recipients: rows.length,
    sentBy: admin.id,
    createdAt: at,
  };
  await repo.broadcasts.insert(rec);
  return rec;
}

/** Puts the message in the admin's own inbox only, to check how it reads. Not logged as a broadcast. */
export async function sendTestBroadcast(admin: User, raw: BroadcastInput, now = new Date()) {
  assertAdmin(admin);
  const input = BroadcastInputSchema.parse(raw);
  await repo.inbox.insertMany([
    {
      id: newId("inb"),
      userId: admin.id,
      kind: input.kind === "promo" ? "promo" : "broadcast",
      dedupeKey: `bc-test:${newId("t")}`,
      title: `[Test] ${input.title}`.slice(0, 255),
      body: input.body || null,
      href: input.href,
      bookingId: null,
      readAt: null,
      createdAt: now.toISOString(),
    },
  ]);
  return { ok: true };
}

export interface BroadcastRow extends BroadcastRecord {
  sentByName: string | null;
}

export async function listBroadcasts(admin: User): Promise<BroadcastRow[]> {
  assertAdmin(admin);
  const list = await repo.broadcasts.list(100);
  const names = new Map<string, string | null>();
  for (const id of new Set(list.map((b) => b.sentBy).filter(Boolean) as string[])) names.set(id, (await repo.users.byId(id))?.name ?? null);
  return list.map((b) => ({ ...b, sentByName: b.sentBy ? (names.get(b.sentBy) ?? null) : null }));
}

export async function searchBroadcastTargets(admin: User, type: "listing" | "venue" | "host", q: string) {
  assertAdmin(admin);
  if (q.trim().length < 2) return [];
  return repo.broadcasts.searchTargets(type, q.slice(0, 60));
}

/** "Booked Sunburn Arena · upcoming", "Everyone in Nagpur"… */
export async function audienceLabel(a: BroadcastAudience): Promise<string> {
  const city = async (id: string | null) => (id ? ` in ${(await repo.cities.byId(id))?.name ?? id}` : "");
  const listing = async (id: string) => (await repo.listings.byId(id))?.title ?? id;
  const venue = async (id: string) => (await repo.venues.byId(id))?.name ?? id;
  const host = async (id: string) => (await repo.hosts.byId(id))?.brandName ?? id;
  const upcoming = (on: boolean) => (on ? " · upcoming bookings" : "");
  switch (a.type) {
    case "all":
      return `Everyone${await city(a.cityId)}`;
    case "booked_any":
      return `Anyone who booked${await city(a.cityId)}${a.sinceDays ? ` in the last ${a.sinceDays} days` : ""}`;
    case "booked_listing":
      return `Booked ${await listing(a.listingId)}${upcoming(a.upcomingOnly)}`;
    case "booked_venue":
      return `Booked at ${await venue(a.venueId)}${upcoming(a.upcomingOnly)}`;
    case "booked_host":
      return `Booked with ${await host(a.hostId)}${upcoming(a.upcomingOnly)}`;
    case "followers":
      return `Follows ${await host(a.hostId)}`;
    case "saved": {
      const l = await repo.listings.byId(a.itemId);
      return `Saved ${l?.title ?? (await venue(a.itemId))}`;
    }
    case "interest": {
      const cat = (await repo.categories.list()).find((c) => c.slug === a.category);
      return `Interested in ${cat?.name ?? a.category}${await city(a.cityId)}`;
    }
    case "hosts":
      return `Host teams${await city(a.cityId)}`;
  }
}
