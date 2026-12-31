import "server-only";
import { blendRatings, type Booking, type HostMember } from "@/contracts";
import { sql } from "kysely";
import { db, withTransaction } from "@/db/client";
import * as M from "@/db/mappers";
import type { BookingItemsTable, BookingsTable } from "@/db/tables";
import { fromISO } from "@/lib/time";
import type { TakenRange } from "@/lib/slots/engine";
import type { BookingEvent, BrandSummary, InboxItem, NotificationRecord, OtpRecord, PaymentRecord, GatewayAccountRecord, Repository } from "../types";
import { discountsRepository } from "./discounts";
import { broadcastsRepository } from "./broadcasts";
import { clubRepository } from "./club";
import { guestListsRepository } from "./guest-lists";
import { festivalListingMethods, festivalRepository } from "./festival";
import { playRepository } from "./play";

type PaymentRecordStatus = PaymentRecord["status"];

/* eslint-disable @typescript-eslint/no-explicit-any */

const HOLDING = ["held", "pending_payment"] as const;
const gatewayAccountFromRow = (r: { hostId: string; provider: string; keyId: string; keySecretEnc: string; webhookSecretEnc: string; webhookToken: string; enabled: number; createdAt: string; updatedAt: string; updatedBy: string | null }): GatewayAccountRecord => ({
  ...r,
  provider: "razorpay",
  enabled: Number(r.enabled) === 1,
});
const SETTLED = ["requested", "confirmed", "checked_in"] as const;
const nowIso = () => new Date().toISOString();

// ---------- reference-data cache ----------
// Cities, areas, categories and templates are read on nearly every request and change rarely
// (superadmin edits). Cached per process; local writes invalidate, the TTL bounds staleness
// when several app instances share one database.
const REF_TTL_MS = 30_000;
// Held on globalThis, per database: Next loads separate module instances for route handlers and pages,
// and an admin write through an API route must invalidate what pages read too.
type RefCache = Map<string, { at: number; value: unknown }>;
const g = globalThis as typeof globalThis & { __localRefCaches?: Map<string, RefCache> };
function refCache(): RefCache {
  const caches = (g.__localRefCaches ??= new Map());
  const url = process.env.DATABASE_URL ?? "";
  if (!caches.has(url)) caches.set(url, new Map());
  return caches.get(url)!;
}
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = refCache().get(key);
  if (hit && Date.now() - hit.at < REF_TTL_MS) return structuredClone(hit.value) as T;
  const value = await load();
  refCache().set(key, { at: Date.now(), value });
  return structuredClone(value);
}
const invalidate = (prefix: string) => {
  const cache = refCache();
  for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
};

// ---------- holds ----------
/** A hold whose timer ran out reads as expired immediately; the row is updated by the sweep. */
function effective(r: BookingsTable): BookingsTable {
  if ((r.status === "held" || r.status === "pending_payment") && r.holdExpiresAt && r.holdExpiresAt < nowIso()) return { ...r, status: "expired" };
  return r;
}
let lastSweep = 0;
async function sweepHolds() {
  const now = Date.now();
  if (now - lastSweep < 15_000) return;
  lastSweep = now;
  const iso = new Date(now).toISOString();
  await db().updateTable("bookings").set({ status: "expired" }).where("status", "in", [...HOLDING]).where("holdExpiresAt", "<", iso).execute();
  if (now - lastPrune > 3_600_000) {
    lastPrune = now;
    // Housekeeping: drop dead sessions, codes and rate-limit windows.
    await db().deleteFrom("authSessions").where("expiresAt", "<", iso).execute();
    await db().deleteFrom("otpCodes").where("expiresAt", "<", iso).execute();
    await db().deleteFrom("rateLimits").where("resetAt", "<", iso).execute();
  }
}
let lastPrune = 0;

/** Bookings that hold inventory right now: settled ones plus unexpired holds. */
const holdsInventory = (eb: any, now: string) =>
  eb.or([eb("b.status", "in", [...SETTLED]), eb.and([eb("b.status", "in", [...HOLDING]), eb("b.holdExpiresAt", ">", now)])]);

type BookingFilter = (qb: any) => any;
async function loadBookings(filter: BookingFilter, order: "createdAt" | null = null): Promise<Booking[]> {
  let q = filter(db().selectFrom("bookings").selectAll());
  if (order) q = q.orderBy(order, "desc");
  const rows: BookingsTable[] = await q.execute();
  if (!rows.length) return [];
  // Small result sets fetch items by id; large ones by the same filter as a subquery (no LIMIT
  // inside IN, which MySQL doesn't support).
  const items: BookingItemsTable[] =
    rows.length <= 500
      ? await db().selectFrom("bookingItems").selectAll().where("bookingId", "in", rows.map((r) => r.id)).execute()
      : await db().selectFrom("bookingItems").selectAll().where("bookingId", "in", filter(db().selectFrom("bookings").select("id"))).execute();
  const byBooking = new Map<string, BookingItemsTable[]>();
  for (const it of items) {
    const list = byBooking.get(it.bookingId);
    if (list) list.push(it);
    else byBooking.set(it.bookingId, [it]);
  }
  return rows.map((r) => M.bookingFromRow(effective(r), byBooking.get(r.id) ?? []));
}

async function loadUsers(filter: (qb: any) => any) {
  const rows = await filter(db().selectFrom("users").selectAll()).execute();
  if (!rows.length) return [];
  const ids = rows.map((r: { id: string }) => r.id);
  const one = ids.length === 1;
  const [saved, following] = await Promise.all([
    db().selectFrom("userSaved").select(["userId", "itemId"]).where("userId", one ? "=" : "in", one ? ids[0] : ids).orderBy("createdAt").execute(),
    db().selectFrom("userFollowing").select(["userId", "hostId"]).where("userId", one ? "=" : "in", one ? ids[0] : ids).orderBy("createdAt").execute(),
  ]);
  return rows.map((r: any) =>
    M.userFromRow(
      r,
      saved.filter((s) => s.userId === r.id).map((s) => s.itemId),
      following.filter((f) => f.userId === r.id).map((f) => f.hostId),
    ),
  );
}

async function loadHosts(filter: (qb: any) => any) {
  const rows = await filter(db().selectFrom("hosts").selectAll()).execute();
  if (!rows.length) return [];
  const ids = rows.map((r: { id: string }) => r.id);
  const docs = await db().selectFrom("hostDocuments").selectAll().where("hostId", "in", ids).execute();
  return rows.map((r: any) => M.hostFromRow(r, docs.filter((d) => d.hostId === r.id)));
}

const first = <T,>(xs: T[]) => xs[0] ?? null;

const toOtp = (r: { codeHash: string; expiresAt: string; attempts: number | string; sentAt: string; channel: string | null; deliveryRef: string | null }): OtpRecord => ({
  codeHash: r.codeHash,
  expiresAt: r.expiresAt,
  attempts: Number(r.attempts),
  sentAt: r.sentAt,
  channel: r.channel === "sms" || r.channel === "whatsapp" ? r.channel : null,
  deliveryRef: r.deliveryRef,
});

export const sqlRepository: Repository = {
  transaction: withTransaction,

  cities: {
    list: async () => (await sqlRepository.cities.listAll()).filter((c) => c.active),
    listAll: () => cached("cities", async () => (await db().selectFrom("cities").selectAll().orderBy("name").execute()).map(M.cityFromRow)),
    insert: async (c) => {
      await db().insertInto("cities").values(M.cityToRow(c)).execute();
      invalidate("cities");
      return c;
    },
    update: async (id, patch) => {
      const row = M.cityPatch(patch);
      if (Object.keys(row).length) await db().updateTable("cities").set(row).where("id", "=", id).execute();
      invalidate("cities");
      return sqlRepository.cities.byId(id);
    },
    bySlug: async (slug) => (await sqlRepository.cities.listAll()).find((c) => c.slug === slug) ?? null,
    byId: async (id) => (await sqlRepository.cities.listAll()).find((c) => c.id === id) ?? null,
  },

  areas: {
    listByCity: async (cityId) => (await allAreas()).filter((a) => a.cityId === cityId),
    byId: async (id) => (await allAreas()).find((a) => a.id === id) ?? null,
    insert: async (a) => {
      await db().insertInto("areas").values(M.areaToRow(a)).execute();
      invalidate("areas");
      return a;
    },
    update: async (id, patch) => {
      const { id: _id, ...rest } = patch;
      void _id;
      if (Object.keys(rest).length) await db().updateTable("areas").set(rest).where("id", "=", id).execute();
      invalidate("areas");
      return sqlRepository.areas.byId(id);
    },
    remove: async (id) => {
      await db().deleteFrom("areas").where("id", "=", id).execute();
      invalidate("areas");
    },
  },

  categories: {
    list: () => cached("categories", async () => (await db().selectFrom("categories").selectAll().orderBy("sort").orderBy("id").execute()).map(M.categoryFromRow)),
    insert: async (c) => {
      await db().insertInto("categories").values(M.categoryToRow(c)).execute();
      invalidate("categories");
      return c;
    },
    update: async (id, patch) => {
      const { id: _id, ...rest } = patch;
      void _id;
      const { hidden, ...cols } = rest;
      const set = { ...cols, ...("blurb" in cols ? { blurb: cols.blurb ?? null } : {}), ...("hidden" in rest ? { hidden: hidden ? 1 : 0 } : {}) };
      if (Object.keys(set).length) await db().updateTable("categories").set(set).where("id", "=", id).execute();
      invalidate("categories");
      return (await sqlRepository.categories.list()).find((c) => c.id === id) ?? null;
    },
    remove: async (id) => {
      await db().deleteFrom("categories").where("id", "=", id).execute();
      invalidate("categories");
    },
  },

  templates: {
    list: () => cached("templates", async () => (await db().selectFrom("journeyTemplates").selectAll().orderBy("sort").orderBy("id").execute()).map(M.templateFromRow)),
    byId: async (id) => (await sqlRepository.templates.list()).find((t) => t.id === id) ?? null,
    insert: async (t) => {
      // New templates go to the end of the list.
      const last = await db().selectFrom("journeyTemplates").select((eb) => eb.fn.max("sort").as("m")).executeTakeFirst();
      await db().insertInto("journeyTemplates").values(M.templateToRow(t, Number(last?.m ?? -1) + 1)).execute();
      invalidate("templates");
      return t;
    },
    update: async (id, patch) => {
      const row = M.templatePatch(patch);
      delete (row as { id?: string }).id;
      if (Object.keys(row).length) await db().updateTable("journeyTemplates").set(row).where("id", "=", id).execute();
      invalidate("templates");
      return sqlRepository.templates.byId(id);
    },
  },

  hosts: {
    byId: async (id) => first(await loadHosts((q) => q.where("id", "=", id))),
    bySlug: async (slug) => first(await loadHosts((q) => q.where("slug", "=", slug))),
    followerCounts: async (hostIds) => {
      if (!hostIds.length) return new Map();
      const rows = await db().selectFrom("userFollowing").select(["hostId", (eb) => eb.fn.countAll<number>().as("n")]).where("hostId", "in", hostIds).groupBy("hostId").execute();
      return new Map(rows.map((r) => [r.hostId, Number(r.n)]));
    },
    hostIdForDocumentMedia: async (mediaId) =>
      (await db().selectFrom("hostDocuments").select("hostId").where("mediaId", "=", mediaId).executeTakeFirst())?.hostId ?? null,
    list: (opts = {}) => loadHosts((q) => (opts.includeUnclaimed ? q : q.where("claimed", "=", 1)).orderBy("submittedAt", "desc")),
    brandSummaries: async (ids) => {
      if (ids && !ids.length) return [];
      let q = db().selectFrom("hosts").select(["id", "slug", "brandName", "cityId", "status", "claimed"]);
      if (ids) q = q.where("id", "in", ids);
      const rows = await q.orderBy("id").execute();
      return rows.map((r) => ({ id: r.id, slug: r.slug, brandName: r.brandName, cityId: r.cityId, status: r.status as BrandSummary["status"], claimed: Number(r.claimed) !== 0 }));
    },
    insert: async (h) => {
      await withTransaction(async () => {
        await db().insertInto("hosts").values({ ...M.hostToRow(h), updatedAt: new Date().toISOString() }).execute();
        if (h.documents.length) await db().insertInto("hostDocuments").values(h.documents.map((d, i) => M.hostDocToRow(h.id, d, i))).execute();
      });
      return h;
    },
    update: async (id, patch) => {
      await withTransaction(async () => {
        const row = M.hostPatch(patch);
        delete (row as { id?: string }).id;
        if (Object.keys(row).length) await db().updateTable("hosts").set({ ...row, updatedAt: new Date().toISOString() }).where("id", "=", id).execute();
        if (patch.documents) {
          await db().deleteFrom("hostDocuments").where("hostId", "=", id).execute();
          if (patch.documents.length) await db().insertInto("hostDocuments").values(patch.documents.map((d, i) => M.hostDocToRow(id, d, i))).execute();
        }
      });
      return sqlRepository.hosts.byId(id);
    },
  },

  members: {
    listByUser: async (userId) =>
      (await db().selectFrom("hostMembers").selectAll().where("userId", "=", userId).where("status", "=", "active").orderBy("createdAt").execute()).map(M.memberFromRow),
    listByHost: async (hostId) => (await db().selectFrom("hostMembers").selectAll().where("hostId", "=", hostId).orderBy("createdAt").execute()).map(M.memberFromRow),
    invitesForPhone: async (phone) =>
      (await db().selectFrom("hostMembers").selectAll().where("phone", "=", phone).where("status", "=", "invited").execute()).map(M.memberFromRow),
    insert: async (input) => {
      const m: HostMember = { ...input, roleId: input.roleId ?? null };
      await db().insertInto("hostMembers").values(M.memberToRow(m)).execute();
      return m;
    },
    update: async (id, patch) => {
      const { id: _id, scope, ...rest } = patch;
      void _id;
      const set = { ...rest, ...(scope !== undefined ? { scope: scope ? JSON.stringify(scope) : null } : {}) };
      if (Object.keys(set).length) await db().updateTable("hostMembers").set(set).where("id", "=", id).execute();
      const row = await db().selectFrom("hostMembers").selectAll().where("id", "=", id).executeTakeFirst();
      return row ? M.memberFromRow(row) : null;
    },
    remove: async (id) => {
      await db().deleteFrom("hostMembers").where("id", "=", id).execute();
    },
  },

  teamRoles: {
    listByHost: async (hostId) => (await db().selectFrom("hostRoles").selectAll().where("hostId", "=", hostId).orderBy("createdAt").execute()).map(M.teamRoleFromRow),
    byId: async (id) => {
      const r = await db().selectFrom("hostRoles").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.teamRoleFromRow(r) : null;
    },
    insert: async (r) => {
      await db().insertInto("hostRoles").values(M.teamRoleToRow(r)).execute();
      return r;
    },
    update: async (id, patch) => {
      await db().updateTable("hostRoles").set({ name: patch.name, permissions: JSON.stringify(patch.permissions) }).where("id", "=", id).execute();
      const r = await db().selectFrom("hostRoles").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.teamRoleFromRow(r) : null;
    },
    remove: async (id) => {
      await db().transaction().execute(async (trx) => {
        await trx.updateTable("hostMembers").set({ roleId: null }).where("roleId", "=", id).execute();
        await trx.deleteFrom("hostRoles").where("id", "=", id).execute();
      });
    },
  },

  listings: {
    listLive: async (cityId) =>
      (await db().selectFrom("listings").selectAll().where("cityId", "=", cityId).where("status", "=", "live").where("visibility", "=", "public").orderBy("createdAt").execute()).map(M.listingFromRow),
    listAll: async () => (await db().selectFrom("listings").selectAll().orderBy("createdAt").execute()).map(M.listingFromRow),
    byShareToken: async (token) => {
      const r = await db().selectFrom("listings").selectAll().where("shareToken", "=", token).executeTakeFirst();
      return r ? M.listingFromRow(r) : null;
    },
    passwordHash: async (id) => (await db().selectFrom("listings").select("passwordHash").where("id", "=", id).executeTakeFirst())?.passwordHash ?? null,
    setPasswordHash: async (id, hash) => {
      await db().updateTable("listings").set({ passwordHash: hash }).where("id", "=", id).execute();
    },
    bySlug: async (cityId, slug) => {
      const r = await db().selectFrom("listings").selectAll().where("cityId", "=", cityId).where("slug", "=", slug).executeTakeFirst();
      return r ? M.listingFromRow(r) : null;
    },
    byId: async (id) => {
      const r = await db().selectFrom("listings").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.listingFromRow(r) : null;
    },
    sessions: async (ids) =>
      ids.length ? (await db().selectFrom("listingSessions").selectAll().where("listingId", "in", ids).orderBy("startsAt").execute()).map(M.sessionFromRow) : [],
    ticketTypes: async (ids) =>
      ids.length ? (await db().selectFrom("ticketTypes").selectAll().where("listingId", "in", ids).orderBy("sort").execute()).map(M.ticketFromRow) : [],
    listByHost: async (hostId) => (await db().selectFrom("listings").selectAll().where("hostId", "=", hostId).orderBy("createdAt").execute()).map(M.listingFromRow),
    insert: async (l) => {
      await db().insertInto("listings").values({ ...M.listingToRow(l), updatedAt: new Date().toISOString() }).execute();
      return l;
    },
    update: async (id, patch) => {
      const row = M.listingPatch(patch);
      delete (row as { id?: string }).id;
      if (Object.keys(row).length) await db().updateTable("listings").set({ ...row, updatedAt: new Date().toISOString() }).where("id", "=", id).execute();
      return sqlRepository.listings.byId(id);
    },
    replaceSessions: async (listingId, sessions) => {
      await withTransaction(async () => {
        // Keep externally-sold counts for sessions that survive the edit.
        const prev = new Map((await db().selectFrom("listingSessions").select(["id", "sold"]).where("listingId", "=", listingId).execute()).map((s) => [s.id, Number(s.sold)]));
        await db().deleteFrom("listingSessions").where("listingId", "=", listingId).execute();
        if (sessions.length)
          await db()
            .insertInto("listingSessions")
            .values(sessions.map((s) => M.sessionToRow({ ...s, sold: s.sold ?? prev.get(s.id) ?? 0 })))
            .execute();
        await db().updateTable("listings").set({ updatedAt: new Date().toISOString() }).where("id", "=", listingId).execute();
      });
    },
    replaceTicketTypes: async (listingId, tickets) => {
      await withTransaction(async () => {
        await db().deleteFrom("ticketTypes").where("listingId", "=", listingId).execute();
        if (tickets.length) await db().insertInto("ticketTypes").values(tickets.map((t, i) => M.ticketToRow(t, i))).execute();
        await db().updateTable("listings").set({ updatedAt: new Date().toISOString() }).where("id", "=", listingId).execute();
      });
    },
    ...festivalListingMethods,
  },

  festival: festivalRepository,
  discounts: discountsRepository,
  broadcasts: broadcastsRepository,
  club: clubRepository,
  guestLists: guestListsRepository,
  play: playRepository,

  content: {
    lastModified: async () => {
      const [listings, venues, hosts] = await Promise.all([
        db().selectFrom("listings").select(["id", "updatedAt", "createdAt"]).execute(),
        db().selectFrom("venues").select(["id", "updatedAt"]).execute(),
        db().selectFrom("hosts").select(["id", "updatedAt", "submittedAt"]).execute(),
      ]);
      const map = (rows: { id: string; at?: string | null }[]) => new Map(rows.filter((r) => r.at).map((r) => [r.id, r.at!]));
      return {
        listings: map(listings.map((r) => ({ id: r.id, at: r.updatedAt ?? r.createdAt }))),
        venues: map(venues.map((r) => ({ id: r.id, at: r.updatedAt }))),
        hosts: map(hosts.map((r) => ({ id: r.id, at: r.updatedAt ?? r.submittedAt }))),
      };
    },
  },

  venues: {
    listLive: async (cityId) => (await db().selectFrom("venues").selectAll().where("cityId", "=", cityId).where("status", "=", "live").orderBy("id").execute()).map(M.venueFromRow),
    listAll: async () => (await db().selectFrom("venues").selectAll().orderBy("id").execute()).map(M.venueFromRow),
    bySlug: async (cityId, slug) => {
      const r = await db().selectFrom("venues").selectAll().where("cityId", "=", cityId).where("slug", "=", slug).executeTakeFirst();
      return r ? M.venueFromRow(r) : null;
    },
    byId: async (id) => {
      const r = await db().selectFrom("venues").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.venueFromRow(r) : null;
    },
    resources: async (ids) =>
      ids.length ? (await db().selectFrom("resources").selectAll().where("venueId", "in", ids).orderBy("sort").execute()).map(M.resourceFromRow) : [],
    slotRules: async (ids) => (ids.length ? (await db().selectFrom("slotRules").selectAll().where("resourceId", "in", ids).execute()).map(M.ruleFromRow) : []),
    blocks: async (ids) =>
      ids.length ? (await db().selectFrom("blocks").selectAll().where("resourceId", "in", ids).orderBy("startsAt").execute()).map(M.blockFromRow) : [],
    taken: async (resourceIds, date, exceptBookingId) => {
      if (!resourceIds.length) return [];
      const now = nowIso();
      // Event times are stored as "YYYY-MM-DDTHH:MM:SS+05:30", so a day is a string range.
      let q = db()
        .selectFrom("bookingItems as i")
        .innerJoin("bookings as b", "b.id", "i.bookingId")
        .select(["i.resourceId", "i.startsAt", "i.endsAt", "b.status"])
        .where("i.resourceId", "in", resourceIds)
        .where("i.startsAt", ">=", `${date}T00:00:00`)
        .where("i.startsAt", "<", `${date}T99`)
        .where((eb) => holdsInventory(eb, now));
      if (exceptBookingId) q = q.where("b.id", "!=", exceptBookingId);
      const rows = await q.execute();
      const out: TakenRange[] = [];
      for (const r of rows) {
        if (!r.resourceId || !r.startsAt || !r.endsAt) continue;
        const s = fromISO(r.startsAt);
        if (s.ymd !== date) continue;
        out.push({
          resourceId: r.resourceId,
          date,
          startMins: s.mins,
          endMins: fromISO(r.endsAt).mins || 1440,
          kind: r.status === "held" || r.status === "pending_payment" ? "held" : "booked",
        });
      }
      return out;
    },
    listByHost: async (hostId) => (await db().selectFrom("venues").selectAll().where("hostId", "=", hostId).orderBy("id").execute()).map(M.venueFromRow),
    insert: async (v) => {
      await db().insertInto("venues").values({ ...M.venueToRow(v), updatedAt: new Date().toISOString() }).execute();
      return v;
    },
    update: async (id, patch) => {
      const row = M.venuePatch(patch);
      delete (row as { id?: string }).id;
      if (Object.keys(row).length) await db().updateTable("venues").set({ ...row, updatedAt: new Date().toISOString() }).where("id", "=", id).execute();
      return sqlRepository.venues.byId(id);
    },
    replaceResources: async (venueId, resources, rules) => {
      await withTransaction(async () => {
        // Blocks and booking history reference courts by id, so update in place and only delete removed ones.
        const existing = new Set((await db().selectFrom("resources").select("id").where("venueId", "=", venueId).execute()).map((r) => r.id));
        const keep = new Set(resources.map((r) => r.id));
        const removed = [...existing].filter((id) => !keep.has(id));
        if (removed.length) await db().deleteFrom("resources").where("id", "in", removed).execute();
        for (const [i, r] of resources.entries()) {
          const row = M.resourceToRow(r, i);
          if (existing.has(r.id)) {
            const { id: _id, ...rest } = row;
            void _id;
            await db().updateTable("resources").set(rest).where("id", "=", r.id).execute();
          } else await db().insertInto("resources").values(row).execute();
        }
        const ids = resources.map((r) => r.id);
        if (ids.length) await db().deleteFrom("slotRules").where("resourceId", "in", ids).execute();
        if (rules.length) await db().insertInto("slotRules").values(rules.map(M.ruleToRow)).execute();
      });
    },
    insertBlock: async (bl) => {
      await db().insertInto("blocks").values(M.blockToRow(bl)).execute();
      return bl;
    },
    removeBlock: async (id) => {
      await db().deleteFrom("blocks").where("id", "=", id).execute();
    },
  },

  bookings: {
    byId: async (id) => first(await loadBookings((q) => q.where("id", "=", id))),
    listByUser: async (userId) => {
      await sweepHolds();
      return loadBookings((q) => q.where("userId", "=", userId), "createdAt");
    },
    listForTargets: async (listingIds, venueIds) => {
      if (!listingIds.length && !venueIds.length) return [];
      await sweepHolds();
      return loadBookings((q) =>
        q.where((eb: any) => {
          const ors = [];
          if (listingIds.length) ors.push(eb("listingId", "in", listingIds));
          if (venueIds.length) ors.push(eb("venueId", "in", venueIds));
          return eb.or(ors);
        }),
      );
    },
    byCode: async (code) => first(await loadBookings((q) => q.where("code", "=", code.trim().toUpperCase()))),
    listAll: async () => {
      await sweepHolds();
      return loadBookings((q) => q, "createdAt");
    },
    listCreatedSince: async (sinceIso) => {
      await sweepHolds();
      return loadBookings((q) => q.where("createdAt", ">=", sinceIso), "createdAt");
    },
    countStartingOn: async (ymd, statuses) => {
      const r = await db()
        .selectFrom("bookings")
        .select((eb) => eb.fn.countAll<number>().as("n"))
        .where("startsAt", ">=", `${ymd}T00:00:00`)
        .where("startsAt", "<", `${ymd}T99`)
        .where("status", "in", statuses)
        .executeTakeFirst();
      return Number(r?.n ?? 0);
    },
    countByUser: async (exclude) => {
      const rows = await db()
        .selectFrom("bookings")
        .select(["userId", (eb) => eb.fn.countAll<number>().as("n")])
        .where("status", "not in", exclude)
        .groupBy("userId")
        .execute();
      return new Map(rows.map((r) => [r.userId, Number(r.n)]));
    },
    noShowCounts: async (userIds) => {
      if (userIds && !userIds.length) return new Map();
      let q = db().selectFrom("bookings").select(["userId", (eb) => eb.fn.countAll<number>().as("n")]).where("status", "=", "no_show");
      if (userIds) q = q.where("userId", "in", userIds);
      const rows = await q.groupBy("userId").execute();
      return new Map(rows.map((r) => [r.userId, Number(r.n)]));
    },
    search: async ({ q, statuses, excludeStatuses, cityId, offset, limit }) => {
      await sweepHolds();
      const needle = q?.trim().toLowerCase();
      // "!" as the LIKE escape character behaves the same on every dialect (backslash doesn't).
      const like = needle ? `%${needle.replace(/[!%_]/g, (c) => "!" + c)}%` : null;
      const filter = (qb: any) => {
        let x = qb;
        if (statuses?.length) x = x.where("status", "in", statuses);
        if (excludeStatuses?.length) x = x.where("status", "not in", excludeStatuses);
        if (cityId) x = x.where("cityId", "=", cityId);
        if (like) {
          const m = (col: string) => sql<boolean>`lower(${sql.ref(col)}) like ${like} escape '!'`;
          x = x.where((eb: any) =>
            eb.or([
              m("code"),
              m("title"),
              m("venueName"),
              m("attendee"),
              eb("userId", "in", eb.selectFrom("users").select("id").where((u: any) => u.or([m("name"), m("phone")]))),
            ]),
          );
        }
        return x;
      };
      const totalRow = await filter(db().selectFrom("bookings").select((eb: any) => eb.fn.countAll().as("n"))).executeTakeFirst();
      const items = await loadBookings((qb) => filter(qb).orderBy("createdAt", "desc").orderBy("id").limit(limit).offset(offset));
      return { total: Number(totalRow?.n ?? 0), items };
    },
    countCouponUses: async (userId, couponCode, exceptId) => {
      const now = nowIso();
      let q = db()
        .selectFrom("bookings as b")
        .select((eb) => eb.fn.countAll<number>().as("n"))
        .where("b.couponCode", "=", couponCode)
        .where((eb) => holdsInventory(eb, now));
      if (userId) q = q.where("b.userId", "=", userId);
      if (exceptId) q = q.where("b.id", "!=", exceptId);
      return Number((await q.executeTakeFirst())?.n ?? 0);
    },
    hasSettledBooking: async (userId, exceptId) => {
      let q = db().selectFrom("bookings").select("id").where("userId", "=", userId).where("status", "in", [...SETTLED, "refunded"]);
      if (exceptId) q = q.where("id", "!=", exceptId);
      return !!(await q.limit(1).executeTakeFirst());
    },
    releaseHolds: async (userId, targetId) => {
      await db()
        .updateTable("bookings")
        .set({ status: "expired" })
        .where("userId", "=", userId)
        .where("status", "in", [...HOLDING])
        .where((eb) => eb.or([eb("listingId", "=", targetId), eb("venueId", "=", targetId)]))
        .execute();
    },
    countLiveHolds: async (userId) => {
      const r = await db()
        .selectFrom("bookings")
        .select((eb) => eb.fn.countAll<number>().as("n"))
        .where("userId", "=", userId)
        .where("status", "in", [...HOLDING])
        .where("holdExpiresAt", ">", nowIso())
        .executeTakeFirst();
      return Number(r?.n ?? 0);
    },
    activeQuantities: async (listingIds) => {
      const byTicket = new Map<string, number>();
      const bySession = new Map<string, number>();
      if (!listingIds.length) return { byTicket, bySession };
      const now = nowIso();
      const rows = await db()
        .selectFrom("bookingItems as i")
        .innerJoin("bookings as b", "b.id", "i.bookingId")
        .select(["i.ticketTypeId", "i.sessionId", (eb) => eb.fn.sum<number>("i.qty").as("qty")])
        .where("b.listingId", "in", listingIds)
        .where((eb) => holdsInventory(eb, now))
        .groupBy(["i.ticketTypeId", "i.sessionId"])
        .execute();
      for (const r of rows) {
        const q = Number(r.qty);
        if (r.ticketTypeId) byTicket.set(r.ticketTypeId, (byTicket.get(r.ticketTypeId) ?? 0) + q);
        if (r.sessionId) bySession.set(r.sessionId, (bySession.get(r.sessionId) ?? 0) + q);
      }
      return { byTicket, bySession };
    },
    listByGroup: async (groupId) => loadBookings((q) => q.where("groupId", "=", groupId)),
    insert: async (bk) => {
      await withTransaction(async () => {
        await db().insertInto("bookings").values(M.bookingToRow(bk)).execute();
        if (bk.items.length) await db().insertInto("bookingItems").values(bk.items.map((it, i) => M.itemToRow(bk.id, it, i))).execute();
      });
      return bk;
    },
    update: async (id, patch) => {
      await withTransaction(async () => {
        const row = M.bookingPatch(patch);
        delete (row as { id?: string }).id;
        if (Object.keys(row).length) await db().updateTable("bookings").set(row).where("id", "=", id).execute();
        if (patch.items) {
          await db().deleteFrom("bookingItems").where("bookingId", "=", id).execute();
          if (patch.items.length) await db().insertInto("bookingItems").values(patch.items.map((it, i) => M.itemToRow(id, it, i))).execute();
        }
      });
      return sqlRepository.bookings.byId(id);
    },
  },

  bookingEvents: {
    insert: async (e) => {
      // Events written in the same millisecond used to tie and come back in random-id order.
      // Bump each booking's timestamp to stay strictly after its previous event. The map is read and
      // written before any await, so unawaited inserts (host-ops.ts:74) still keep their call order.
      const prevMs = lastBookingEventMs.get(e.bookingId) ?? 0;
      const ms = Math.max(Date.parse(e.createdAt) || 0, prevMs + 1);
      lastBookingEventMs.set(e.bookingId, ms);
      await db().insertInto("bookingEvents").values({ id: e.id, bookingId: e.bookingId, kind: e.kind, actorUserId: e.actorUserId, actorRole: e.actorRole, data: JSON.stringify(e.data ?? {}), createdAt: new Date(ms).toISOString() }).execute();
    },
    listByBooking: async (bookingId) =>
      (await db().selectFrom("bookingEvents").selectAll().where("bookingId", "=", bookingId).orderBy("createdAt").orderBy("id").execute()).map(eventFromRow),
  },

  notifications: {
    tryInsert: async (n) => {
      try {
        await db().insertInto("notifications").values({ ...n }).execute();
        return true;
      } catch (e) {
        if (/unique|duplicate/i.test(String((e as Error).message))) return false;
        throw e;
      }
    },
    update: async (id, patch) => {
      await db().updateTable("notifications").set(patch).where("id", "=", id).execute();
    },
    failByRef: async (provider, ref, error) => {
      const r = await db().updateTable("notifications").set({ status: "failed", error }).where("provider", "=", provider).where("providerRef", "=", ref).where("status", "=", "sent").executeTakeFirst();
      return Number(r.numUpdatedRows) > 0;
    },
    listByBooking: async (bookingId) =>
      (await db().selectFrom("notifications").selectAll().where("bookingId", "=", bookingId).orderBy("createdAt").orderBy("id").execute()).map(notificationFromRow),
    listForBookings: async (bookingIds, limit = 50) =>
      bookingIds.length
        ? (await db().selectFrom("notifications").selectAll().where("bookingId", "in", bookingIds.slice(0, 500)).orderBy("createdAt", "desc").orderBy("id").limit(limit).execute()).map(notificationFromRow)
        : [],
  },

  inbox: {
    tryInsert: async (n) => {
      try {
        await db().insertInto("userNotifications").values({ ...n }).execute();
        return true;
      } catch (e) {
        if (/unique|duplicate/i.test(String((e as Error).message))) return false;
        throw e;
      }
    },
    listByUser: async (userId, { before, limit = 30 } = {}) => {
      let q = db().selectFrom("userNotifications").selectAll().where("userId", "=", userId);
      if (before) q = q.where("createdAt", "<", before);
      return (await q.orderBy("createdAt", "desc").orderBy("id", "desc").limit(Math.min(Math.max(limit, 1), 100)).execute()) as InboxItem[];
    },
    countUnread: async (userId) =>
      Number(
        (await db().selectFrom("userNotifications").select((eb) => eb.fn.countAll<number>().as("n")).where("userId", "=", userId).where("readAt", "is", null).executeTakeFirst())?.n ?? 0,
      ),
    markRead: async (userId, ids, at) => {
      if (ids && !ids.length) return;
      let q = db().updateTable("userNotifications").set({ readAt: at }).where("userId", "=", userId).where("readAt", "is", null);
      if (ids) q = q.where("id", "in", ids.slice(0, 200));
      await q.execute();
    },
    insertMany: async (rows) => {
      for (let i = 0; i < rows.length; i += 300) await db().insertInto("userNotifications").values(rows.slice(i, i + 300)).execute();
    },
  },

  users: {
    list: () => loadUsers((q) => q.orderBy("createdAt", "desc")),
    count: async () => Number((await db().selectFrom("users").select((eb) => eb.fn.countAll<number>().as("n")).executeTakeFirst())?.n ?? 0),
    byId: async (id) => first(await loadUsers((q) => q.where("id", "=", id))),
    byPhone: async (phone) => first(await loadUsers((q) => q.where("phone", "=", phone))),
    insert: async (u) => {
      await withTransaction(async () => {
        await db().insertInto("users").values(M.userToRow(u)).execute();
        await replaceSaved(u.id, u.saved ?? [], u.createdAt);
        await replaceFollowing(u.id, u.following ?? [], u.createdAt);
      });
      return u;
    },
    update: async (id, patch) => {
      await withTransaction(async () => {
        const row = M.userPatch(patch);
        delete (row as { id?: string }).id;
        if (Object.keys(row).length) await db().updateTable("users").set(row).where("id", "=", id).execute();
        if (patch.saved) await replaceSaved(id, patch.saved, nowIso());
        if (patch.following) await replaceFollowing(id, patch.following, nowIso());
      });
      return sqlRepository.users.byId(id);
    },
  },

  otps: {
    get: async (phone) => {
      const r = await db().selectFrom("otpCodes").selectAll().where("phone", "=", phone).executeTakeFirst();
      return r ? toOtp(r) : null;
    },
    put: async (phone, rec) => {
      await withTransaction(async () => {
        await db().deleteFrom("otpCodes").where("phone", "=", phone).execute();
        await db().insertInto("otpCodes").values({ phone, codeHash: rec.codeHash, expiresAt: rec.expiresAt, attempts: rec.attempts, sentAt: rec.sentAt, channel: rec.channel ?? null, deliveryRef: rec.deliveryRef ?? null }).execute();
      });
    },
    setDelivery: async (phone, d) => {
      await db().updateTable("otpCodes").set({ channel: d.channel, deliveryRef: d.deliveryRef, expiresAt: d.expiresAt }).where("phone", "=", phone).execute();
    },
    byDeliveryRef: async (ref) => {
      const r = await db().selectFrom("otpCodes").selectAll().where("deliveryRef", "=", ref).executeTakeFirst();
      return r ? { phone: r.phone, rec: toOtp(r) } : null;
    },
    reserveAttempt: async (phone, max) => {
      const r = await db()
        .updateTable("otpCodes")
        .set((eb) => ({ attempts: eb("attempts", "+", 1) }))
        .where("phone", "=", phone)
        .where("attempts", "<", max)
        .executeTakeFirst();
      return Number(r.numUpdatedRows) > 0;
    },
    remove: async (phone) => {
      await db().deleteFrom("otpCodes").where("phone", "=", phone).execute();
    },
  },

  authSessions: {
    create: async (s) => {
      await db().insertInto("authSessions").values(s).execute();
    },
    get: async (id, now) => {
      const r = await db().selectFrom("authSessions").select(["userId", "expiresAt"]).where("id", "=", id).where("expiresAt", ">", now).executeTakeFirst();
      return r ?? null;
    },
    touch: async (id, expiresAt) => {
      await db().updateTable("authSessions").set({ expiresAt }).where("id", "=", id).execute();
    },
    remove: async (id) => {
      await db().deleteFrom("authSessions").where("id", "=", id).execute();
    },
    removeForUser: async (userId) => {
      await db().deleteFrom("authSessions").where("userId", "=", userId).execute();
    },
  },

  rateLimits: {
    hit: (key, windowMs, now) =>
      withTransaction(async () => {
        const iso = now.toISOString();
        const r = await db().selectFrom("rateLimits").selectAll().where("key", "=", key).executeTakeFirst();
        if (!r || r.resetAt <= iso) {
          const resetAt = new Date(now.getTime() + windowMs).toISOString();
          if (r) await db().updateTable("rateLimits").set({ count: 1, resetAt }).where("key", "=", key).execute();
          else await db().insertInto("rateLimits").values({ key, count: 1, resetAt }).execute();
          return { count: 1, resetAt };
        }
        await db().updateTable("rateLimits").set((eb) => ({ count: eb("count", "+", 1) })).where("key", "=", key).execute();
        return { count: Number(r.count) + 1, resetAt: r.resetAt };
      }),
  },

  payments: {
    insert: async (p) => {
      await db().insertInto("payments").values({ ...p, orderId: p.orderId ?? null, gatewayHostId: p.gatewayHostId ?? null, amount: M.toPaise(p.amount) }).execute();
    },
    byOrderId: async (orderId) => {
      const p = await db().selectFrom("payments").selectAll().where("orderId", "=", orderId).orderBy("createdAt").executeTakeFirst();
      return p ? { ...p, status: p.status as PaymentRecordStatus, amount: M.fromPaise(p.amount), orderId: p.orderId } : null;
    },
    update: async (id, patch) => {
      await db().updateTable("payments").set(patch).where("id", "=", id).execute();
    },
    refundTotals: async (bookingIds) => {
      const out = new Map<string, number>();
      if (!bookingIds.length) return out;
      for (let i = 0; i < bookingIds.length; i += 500) {
        const rows = await db()
          .selectFrom("payments")
          .select(["bookingId", (eb) => eb.fn.sum<number>("amount").as("total")])
          .where("status", "=", "refund")
          .where("bookingId", "in", bookingIds.slice(i, i + 500))
          .groupBy("bookingId")
          .execute();
        for (const r of rows) out.set(r.bookingId, M.fromPaise(Number(r.total)));
      }
      return out;
    },
    lastCollectedBy: async (hostId) => {
      const p = await db().selectFrom("payments").selectAll().where("gatewayHostId", "=", hostId).where("status", "=", "success").orderBy("createdAt", "desc").executeTakeFirst();
      return p ? { ...p, status: p.status as PaymentRecordStatus, amount: M.fromPaise(p.amount) } : null;
    },
    vendorCollected: async (bookingIds) => {
      const out = new Map<string, string>();
      for (let i = 0; i < bookingIds.length; i += 500) {
        const rows = await db()
          .selectFrom("payments")
          .select(["bookingId", "gatewayHostId"])
          .where("status", "=", "success")
          .where("gatewayHostId", "is not", null)
          .where("bookingId", "in", bookingIds.slice(i, i + 500))
          .execute();
        for (const r of rows) out.set(r.bookingId, r.gatewayHostId!);
      }
      return out;
    },
    listByBooking: async (bookingId) =>
      (await db().selectFrom("payments").selectAll().where("bookingId", "=", bookingId).orderBy("createdAt").execute()).map(({ orderId, gatewayHostId, ...p }) => ({
        ...p,
        ...(orderId ? { orderId } : {}),
        ...(gatewayHostId ? { gatewayHostId } : {}),
        status: p.status as PaymentRecordStatus,
        amount: M.fromPaise(p.amount),
      })),
  },

  listingOffers: {
    byListing: async (listingId) =>
      (await db().selectFrom("listingOffers").selectAll().where("listingId", "=", listingId).execute()).map((r) => ({
        source: r.source, url: r.url, priceFrom: r.priceFrom == null ? null : M.fromPaise(Number(r.priceFrom)), soldOut: Number(r.soldOut) === 1, checkedAt: r.checkedAt,
      })),
  },

  views: {
    record: async (targetId, day) => {
      // Portable upsert: update, and insert when there was nothing to update.
      const res = await db().updateTable("listingViews").set((eb) => ({ count: eb("count", "+", 1) })).where("targetId", "=", targetId).where("day", "=", day).executeTakeFirst();
      if (Number(res.numUpdatedRows) > 0) return;
      try {
        await db().insertInto("listingViews").values({ targetId, day, count: 1 }).execute();
      } catch {
        // Lost a race with a concurrent first view of the day; count it on the row that won.
        await db().updateTable("listingViews").set((eb) => ({ count: eb("count", "+", 1) })).where("targetId", "=", targetId).where("day", "=", day).execute();
      }
    },
    totals: async (targetIds, fromDay, toDay) => {
      if (!targetIds.length) return 0;
      const r = await db()
        .selectFrom("listingViews")
        .select((eb) => eb.fn.sum<number>("count").as("n"))
        .where("targetId", "in", targetIds)
        .where("day", ">=", fromDay)
        .where("day", "<=", toDay)
        .executeTakeFirst();
      return Number(r?.n ?? 0);
    },
  },

  revisions: {
    pendingFor: async (targetId) => {
      const r = await db().selectFrom("listingRevisions").selectAll().where("targetId", "=", targetId).where("status", "=", "pending").executeTakeFirst();
      return r ? revisionFromRow(r) : null;
    },
    listPending: async () =>
      (await db().selectFrom("listingRevisions").selectAll().where("status", "=", "pending").orderBy("createdAt", "desc").execute()).map(revisionFromRow),
    submit: async (r) => {
      await withTransaction(async () => {
        await db().deleteFrom("listingRevisions").where("targetId", "=", r.targetId).where("status", "=", "pending").execute();
        await db()
          .insertInto("listingRevisions")
          .values({ ...r, input: JSON.stringify(r.input) })
          .execute();
      });
    },
    lastDecided: async (targetId) => {
      const r = await db()
        .selectFrom("listingRevisions")
        .selectAll()
        .where("targetId", "=", targetId)
        .where("status", "!=", "pending")
        .orderBy("decidedAt", "desc")
        .limit(1)
        .executeTakeFirst();
      return r ? revisionFromRow(r) : null;
    },
    decide: async (id, status, note, at) => {
      await db().updateTable("listingRevisions").set({ status, note, decidedAt: at }).where("id", "=", id).execute();
    },
  },

  media: {
    insert: async (m) => {
      await db()
        .insertInto("media")
        .values({ id: m.id, ownerId: m.ownerId, contentType: m.contentType, private: m.private ? 1 : 0, bytes: m.data.length, data: m.data.toString("base64"), createdAt: m.createdAt })
        .execute();
    },
    get: async (id) => {
      const r = await db().selectFrom("media").select(["contentType", "data", "private", "ownerId"]).where("id", "=", id).executeTakeFirst();
      return r ? { contentType: r.contentType, data: Buffer.from(r.data, "base64"), private: Number(r.private) === 1, ownerId: r.ownerId } : null;
    },
    exists: async (id) => !!(await db().selectFrom("media").select("id").where("id", "=", id).where("private", "=", 0).executeTakeFirst()),
  },

  coupons: {
    byCode: async (code) => {
      const r = await db().selectFrom("coupons").selectAll().where("code", "=", code.trim().toUpperCase()).where("active", "=", 1).executeTakeFirst();
      return r ? M.couponFromRow(r) : null;
    },
    byId: async (id) => {
      const r = await db().selectFrom("coupons").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.couponRecordFromRow(r) : null;
    },
    list: async () => (await db().selectFrom("coupons").selectAll().orderBy("code").execute()).map(M.couponRecordFromRow),
    insert: async (c) => {
      await db().insertInto("coupons").values(M.couponToRow(c)).execute();
      return c;
    },
    update: async (id, c) => {
      const { id: _id, ...row } = M.couponToRow(c);
      void _id;
      await db().updateTable("coupons").set(row).where("id", "=", id).execute();
      const r = await db().selectFrom("coupons").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.couponRecordFromRow(r) : null;
    },
    remove: async (id) => {
      await db().deleteFrom("coupons").where("id", "=", id).execute();
    },
    usage: async () => {
      const rows = await db()
        .selectFrom("bookings")
        .select(["couponCode", (eb) => eb.fn.countAll<number>().as("uses"), (eb) => eb.fn.sum<number>("discount").as("discount")])
        .where("couponCode", "is not", null)
        .where("status", "in", [...SETTLED, "refunded", "cancelled"])
        .groupBy("couponCode")
        .execute();
      return new Map(rows.map((r) => [r.couponCode!, { uses: Number(r.uses), discount: M.fromPaise(Number(r.discount ?? 0)) }]));
    },
  },

  places: {
    byId: async (id) => {
      const r = await db().selectFrom("places").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.placeFromRow(r) : null;
    },
    bySlug: async (cityId, slug) => {
      const r = await db().selectFrom("places").selectAll().where("cityId", "=", cityId).where("slug", "=", slug).executeTakeFirst();
      return r ? M.placeFromRow(r) : null;
    },
    listByCity: async (cityId, opts = {}) => {
      let q = db().selectFrom("places").selectAll().where("cityId", "=", cityId);
      if (opts.type) q = q.where("type", "=", opts.type);
      if (!opts.includeHidden) q = q.where("status", "!=", "hidden");
      return (await q.orderBy("name").orderBy("id").execute()).map(M.placeFromRow);
    },
    listByHost: async (hostId, opts = {}) => {
      let q = db().selectFrom("places").selectAll().where("hostId", "=", hostId);
      if (!opts.includeHidden) q = q.where("status", "!=", "hidden");
      return (await q.orderBy("name").orderBy("id").execute()).map(M.placeFromRow);
    },
    byFsqIds: async (fsqIds) => {
      const out = new Map<string, import("@/contracts").Place>();
      // Chunked: one IN list per 500 ids keeps every engine under its parameter limit.
      for (let i = 0; i < fsqIds.length; i += 500) {
        const rows = await db().selectFrom("places").selectAll().where("fsqPlaceId", "in", fsqIds.slice(i, i + 500)).execute();
        for (const r of rows) out.set(r.fsqPlaceId!, M.placeFromRow(r));
      }
      return out;
    },
    byVenueIds: async (venueIds) => {
      const out = new Map<string, import("@/contracts").Place>();
      for (let i = 0; i < venueIds.length; i += 500) {
        const rows = await db().selectFrom("places").selectAll().where("venueId", "in", venueIds.slice(i, i + 500)).orderBy("createdAt").execute();
        for (const r of rows) if (!out.has(r.venueId!)) out.set(r.venueId!, M.placeFromRow(r));
      }
      return out;
    },
    slugsInCity: async (cityId) => new Set((await db().selectFrom("places").select("slug").where("cityId", "=", cityId).execute()).map((r) => r.slug)),
    insert: async (p) => {
      await db().insertInto("places").values(M.placeToRow(p)).execute();
      return p;
    },
    update: async (id, patch) => {
      const row = M.placePatch(patch);
      if (Object.keys(row).length) await db().updateTable("places").set(row).where("id", "=", id).execute();
      return sqlRepository.places.byId(id);
    },
    adminSearch: async (f) => {
      let q = db().selectFrom("places");
      if (f.cityId) q = q.where("cityId", "=", f.cityId);
      if (f.type) q = q.where("type", "=", f.type);
      if (f.status) q = q.where("status", "=", f.status);
      if (f.source) q = q.where("source", "=", f.source);
      if (f.hostId) q = q.where("hostId", "=", f.hostId);
      if (f.hasGoogleId !== undefined) q = q.where("googlePlaceId", f.hasGoogleId ? "is not" : "is", null);
      if (f.claimed !== undefined) q = q.where("hostId", "in", db().selectFrom("hosts").select("id").where("claimed", "=", f.claimed ? 1 : 0));
      if (f.q) {
        // lower() on both sides: LIKE is case-sensitive on Postgres.
        const like = `%${f.q.toLowerCase().replace(/[%_\\]/g, "")}%`;
        q = q.where((eb) => eb.or([eb(eb.fn("lower", ["name"]), "like", like), eb(eb.fn("lower", ["address"]), "like", like)]));
      }
      const total = Number((await q.select((eb) => eb.fn.countAll<number>().as("n")).executeTakeFirst())?.n ?? 0);
      const rows = await q.selectAll().orderBy("name").orderBy("id").limit(f.limit).offset(f.offset).execute();
      return { total, items: rows.map(M.placeFromRow) };
    },
  },

  claims: {
    byId: async (id) => {
      const r = await db().selectFrom("placeClaims").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.claimFromRow(r) : null;
    },
    listByHost: async (hostId) =>
      (await db().selectFrom("placeClaims").selectAll().where("hostId", "=", hostId).orderBy("createdAt", "desc").orderBy("id").execute()).map(M.claimFromRow),
    listByUser: async (userId) =>
      (await db().selectFrom("placeClaims").selectAll().where("userId", "=", userId).orderBy("createdAt", "desc").orderBy("id").execute()).map(M.claimFromRow),
    listByStatus: async (statuses) => {
      if (!statuses.length) return [];
      return (await db().selectFrom("placeClaims").selectAll().where("status", "in", statuses).orderBy("createdAt").orderBy("id").execute()).map(M.claimFromRow);
    },
    insert: async (c) => {
      await db().insertInto("placeClaims").values(M.claimToRow(c)).execute();
      return c;
    },
    update: async (id, patch) => {
      const row: Record<string, unknown> = { ...patch };
      if (patch.documents) row.documents = JSON.stringify(patch.documents);
      for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k];
      if (Object.keys(row).length) await db().updateTable("placeClaims").set(row).where("id", "=", id).execute();
      return sqlRepository.claims.byId(id);
    },
  },

  reviews: {
    byId: async (id) => {
      const r = await db().selectFrom("reviews").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.reviewFromRow(r) : null;
    },
    bySourceRef: async (source, sourceRef) => {
      const r = await db().selectFrom("reviews").selectAll().where("source", "=", source).where("sourceRef", "=", sourceRef).executeTakeFirst();
      return r ? M.reviewFromRow(r) : null;
    },
    listForTarget: async (kind, targetId, opts = {}) => {
      let q = db().selectFrom("reviews").selectAll().where("targetKind", "=", kind).where("targetId", "=", targetId);
      if (opts.published !== undefined) q = q.where("published", "=", opts.published ? 1 : 0);
      q = q.orderBy("reviewedAt", "desc").orderBy("id");
      if (opts.limit !== undefined) q = q.limit(opts.limit).offset(opts.offset ?? 0);
      return (await q.execute()).map(M.reviewFromRow);
    },
    listByUser: async (userId) =>
      (await db().selectFrom("reviews").selectAll().where("userId", "=", userId).orderBy("reviewedAt", "desc").orderBy("id").execute()).map(M.reviewFromRow),
    insert: (r) =>
      withTransaction(async () => {
        await db().insertInto("reviews").values(M.reviewToRow(r)).execute();
        await sqlRepository.ratings.recompute(r.targetKind, r.targetId);
        return r;
      }),
    update: (id, patch) =>
      withTransaction(async () => {
        const before = await sqlRepository.reviews.byId(id);
        if (!before) return null;
        const row: Record<string, unknown> = { ...patch };
        if (patch.published !== undefined) row.published = patch.published ? 1 : 0;
        for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k];
        if (Object.keys(row).length) await db().updateTable("reviews").set(row).where("id", "=", id).execute();
        const after = (await sqlRepository.reviews.byId(id))!;
        await sqlRepository.ratings.recompute(after.targetKind, after.targetId);
        if (before.targetKind !== after.targetKind || before.targetId !== after.targetId) await sqlRepository.ratings.recompute(before.targetKind, before.targetId);
        return after;
      }),
    remove: (id) =>
      withTransaction(async () => {
        const before = await sqlRepository.reviews.byId(id);
        if (!before) return;
        await db().deleteFrom("reviews").where("id", "=", id).execute();
        await sqlRepository.ratings.recompute(before.targetKind, before.targetId);
      }),
    upsertBySourceRef: (r) =>
      withTransaction(async () => {
        if (!r.sourceRef) throw new Error("upsertBySourceRef needs a sourceRef");
        const existing = await sqlRepository.reviews.bySourceRef(r.source, r.sourceRef);
        if (!existing) return sqlRepository.reviews.insert(r);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { id: _id, createdAt: _c, ...patch } = r;
        return (await sqlRepository.reviews.update(existing.id, patch))!;
      }),
    adminSearch: async (f) => {
      let q = db().selectFrom("reviews");
      if (f.published !== undefined) q = q.where("published", "=", f.published ? 1 : 0);
      if (f.source) q = q.where("source", "=", f.source);
      if (f.targetKind) q = q.where("targetKind", "=", f.targetKind);
      if (f.targetId) q = q.where("targetId", "=", f.targetId);
      if (f.rating) q = q.where("rating", "=", f.rating);
      if (f.q) {
        // lower() on both sides: LIKE is case-sensitive on Postgres.
        const like = `%${f.q.toLowerCase().replace(/[%_\\]/g, "")}%`;
        q = q.where((eb) => eb.or([eb(eb.fn("lower", ["authorName"]), "like", like), eb(eb.fn("lower", ["title"]), "like", like), eb(eb.fn("lower", ["body"]), "like", like)]));
      }
      const total = Number((await q.select((eb) => eb.fn.countAll<number>().as("n")).executeTakeFirst())?.n ?? 0);
      const rows = await q.selectAll().orderBy("reviewedAt", "desc").orderBy("id").limit(f.limit).offset(f.offset).execute();
      return { total, items: rows.map(M.reviewFromRow) };
    },
    counts: async () => {
      const rows = await db().selectFrom("reviews").select(["published", (eb) => eb.fn.countAll<number>().as("n")]).groupBy("published").execute();
      const n = (p: number) => Number(rows.find((r) => Number(r.published) === p)?.n ?? 0);
      return { published: n(1), unpublished: n(0) };
    },
  },

  ratings: {
    summaries: async (kind, targetId) =>
      (await db().selectFrom("ratingSummaries").selectAll().where("targetKind", "=", kind).where("targetId", "=", targetId).orderBy("source").execute()).map(
        M.ratingSummaryFromRow,
      ),
    upsertSummary: (s) =>
      withTransaction(async () => {
        if (s.source === "internal") throw new Error("The internal summary is computed from reviews");
        await putSummary(s);
        await writeBlend(s.targetKind, s.targetId);
      }),
    removeSummary: (kind, targetId, source) =>
      withTransaction(async () => {
        await db().deleteFrom("ratingSummaries").where("targetKind", "=", kind).where("targetId", "=", targetId).where("source", "=", source).execute();
        await writeBlend(kind, targetId);
      }),
    search: async (f) => {
      let q = db().selectFrom("ratingSummaries");
      if (f.source) q = q.where("source", "=", f.source);
      if (f.targetKind) q = q.where("targetKind", "=", f.targetKind);
      if (f.targetId) q = q.where("targetId", "=", f.targetId);
      const total = Number((await q.select((eb) => eb.fn.countAll<number>().as("n")).executeTakeFirst())?.n ?? 0);
      const rows = await q.selectAll().orderBy("fetchedAt", "desc").orderBy("targetId").orderBy("source").limit(f.limit).offset(f.offset).execute();
      return { total, items: rows.map(M.ratingSummaryFromRow) };
    },
    recompute: (kind, targetId) =>
      withTransaction(async () => {
        const agg = await db()
          .selectFrom("reviews")
          .select([(eb) => eb.fn.countAll<number>().as("n"), (eb) => eb.fn.avg<number>("rating").as("avg")])
          .where("targetKind", "=", kind)
          .where("targetId", "=", targetId)
          .where("source", "=", "internal")
          .where("published", "=", 1)
          .executeTakeFirst();
        const n = Number(agg?.n ?? 0);
        if (n > 0) {
          await putSummary({ targetKind: kind, targetId, source: "internal", rating: Math.round(Number(agg!.avg) * 100) / 100, ratingCount: n, sourceUrl: null, fetchedAt: nowIso() });
        } else {
          await db().deleteFrom("ratingSummaries").where("targetKind", "=", kind).where("targetId", "=", targetId).where("source", "=", "internal").execute();
        }
        return writeBlend(kind, targetId);
      }),
  },

  importRuns: {
    insert: async (r) => {
      await db().insertInto("importRuns").values(importRunToRow(r)).execute();
      return r;
    },
    byId: async (id) => {
      const r = await db().selectFrom("importRuns").select(IMPORT_RUN_COLS).where("id", "=", id).executeTakeFirst();
      return r ? importRunFromRow(r) : null;
    },
    snapshot: async (id) => (await db().selectFrom("importRuns").select("snapshot").where("id", "=", id).executeTakeFirst())?.snapshot ?? null,
    list: async (filter = {}) => {
      let q = db().selectFrom("importRuns").select(IMPORT_RUN_COLS);
      if (filter.source) q = q.where("source", "=", filter.source);
      if (filter.cityId) q = q.where("cityId", "=", filter.cityId);
      return (await q.orderBy("startedAt", "desc").orderBy("id", "desc").limit(filter.limit ?? 50).execute()).map(importRunFromRow);
    },
    active: async (source, cityId) =>
      (await db().selectFrom("importRuns").select(IMPORT_RUN_COLS).where("source", "=", source).where("cityId", "=", cityId).where("status", "in", ["queued", "running"]).execute()).map(
        importRunFromRow,
      ),
    update: async (id, patch) => {
      const { snapshot, ...rest } = patch;
      const row: Record<string, unknown> = { ...rest };
      if ("progress" in patch) row.progress = patch.progress ? JSON.stringify(patch.progress) : null;
      if ("summary" in patch) row.summary = patch.summary ? JSON.stringify(patch.summary) : null;
      if (snapshot !== undefined) row.snapshot = snapshot;
      if (Object.keys(row).length) await db().updateTable("importRuns").set(row).where("id", "=", id).execute();
    },
    failStale: async (before, at, error) => {
      const res = await db()
        .updateTable("importRuns")
        .set({ status: "failed", finishedAt: at, error })
        .where("status", "in", ["queued", "running"])
        .where("startedAt", "<", before)
        .executeTakeFirst();
      return Number(res.numUpdatedRows);
    },
  },

  googlePlaceCache: {
    get: async (googlePlaceId) => {
      const r = await db().selectFrom("googlePlaceCache").select(["fields", "payload", "fetchedAt"]).where("googlePlaceId", "=", googlePlaceId).executeTakeFirst();
      return r ?? null;
    },
    put: async (googlePlaceId, e) => {
      // Portable upsert: update, and insert when there was nothing to update.
      const row = { fields: e.fields, payload: e.payload, fetchedAt: e.fetchedAt };
      const res = await db().updateTable("googlePlaceCache").set(row).where("googlePlaceId", "=", googlePlaceId).executeTakeFirst();
      if (Number(res.numUpdatedRows) > 0) return;
      try {
        await db().insertInto("googlePlaceCache").values({ googlePlaceId, ...row }).execute();
      } catch {
        // Lost a race with a concurrent render that cached the same place: keep the newest.
        await db().updateTable("googlePlaceCache").set(row).where("googlePlaceId", "=", googlePlaceId).execute();
      }
    },
    pruneBefore: async (before) => {
      const res = await db().deleteFrom("googlePlaceCache").where("fetchedAt", "<", before).executeTakeFirst();
      return Number(res.numDeletedRows);
    },
  },

  blog: {
    authors: {
      list: async () => (await db().selectFrom("blogAuthors").selectAll().orderBy("name").execute()).map(M.blogAuthorFromRow),
      byId: async (id) => first((await db().selectFrom("blogAuthors").selectAll().where("id", "=", id).execute()).map(M.blogAuthorFromRow)),
      bySlug: async (slug) => first((await db().selectFrom("blogAuthors").selectAll().where("slug", "=", slug).execute()).map(M.blogAuthorFromRow)),
      insert: async (a) => void (await db().insertInto("blogAuthors").values(M.blogAuthorToRow(a)).execute()),
      update: async (id, patch) => {
        const row: Record<string, unknown> = { ...patch };
        if ("links" in patch) row.links = JSON.stringify(patch.links ?? {});
        if (Object.keys(row).length) await db().updateTable("blogAuthors").set(row).where("id", "=", id).execute();
      },
      remove: async (id) => void (await db().deleteFrom("blogAuthors").where("id", "=", id).execute()),
    },
    categories: {
      list: async () => (await db().selectFrom("blogCategories").selectAll().orderBy("sort").orderBy("name").execute()).map(M.blogCategoryFromRow),
      byId: async (id) => first((await db().selectFrom("blogCategories").selectAll().where("id", "=", id).execute()).map(M.blogCategoryFromRow)),
      bySlug: async (slug) => first((await db().selectFrom("blogCategories").selectAll().where("slug", "=", slug).execute()).map(M.blogCategoryFromRow)),
      insert: async (c) => void (await db().insertInto("blogCategories").values(M.blogCategoryToRow(c)).execute()),
      update: async (id, patch) => {
        if (Object.keys(patch).length) await db().updateTable("blogCategories").set(patch).where("id", "=", id).execute();
      },
      remove: async (id) => void (await db().deleteFrom("blogCategories").where("id", "=", id).execute()),
    },
    posts: {
      list: async (filter = {}) => {
        let q = db().selectFrom("blogPosts").selectAll();
        if (filter.status) q = q.where("status", "=", filter.status);
        if (filter.authorId) q = q.where("authorId", "=", filter.authorId);
        if (filter.categoryId) q = q.where("categoryId", "=", filter.categoryId);
        if (filter.tagSlug) q = q.where("id", "in", db().selectFrom("blogPostTags").select("postId").where("tagSlug", "=", filter.tagSlug));
        const posts = await loadBlogPosts(await q.execute());
        // In code: databases disagree on where NULLs sort.
        return posts.sort((a, b) => (b.publishedAt ?? "\uffff").localeCompare(a.publishedAt ?? "\uffff") || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
      },
      byId: async (id) => first(await loadBlogPosts(await db().selectFrom("blogPosts").selectAll().where("id", "=", id).execute())),
      bySlug: async (slug) => first(await loadBlogPosts(await db().selectFrom("blogPosts").selectAll().where("slug", "=", slug).execute())),
      countBy: async (filter) => {
        let q = db().selectFrom("blogPosts").select((eb) => eb.fn.countAll<number>().as("n"));
        if (filter.authorId) q = q.where("authorId", "=", filter.authorId);
        if (filter.categoryId) q = q.where("categoryId", "=", filter.categoryId);
        return Number((await q.executeTakeFirst())?.n ?? 0);
      },
      insert: async (p) => {
        await withTransaction(async () => {
          await db().insertInto("blogPosts").values(M.blogPostToRow(p)).execute();
          if (p.tags.length) await db().insertInto("blogPostTags").values(blogTagRows(p.id, p.tags)).execute();
        });
      },
      update: async (id, patch) => {
        await withTransaction(async () => {
          const row: Record<string, unknown> = { ...patch };
          delete row.tags;
          if ("featured" in patch) row.featured = patch.featured ? 1 : 0;
          if (patch.publishedAt) row.publishedAt = new Date(patch.publishedAt).toISOString();
          if (Object.keys(row).length) await db().updateTable("blogPosts").set(row).where("id", "=", id).execute();
          if (patch.tags) {
            await db().deleteFrom("blogPostTags").where("postId", "=", id).execute();
            if (patch.tags.length) await db().insertInto("blogPostTags").values(blogTagRows(id, patch.tags)).execute();
          }
        });
      },
      remove: async (id) => {
        await withTransaction(async () => {
          // Explicit: SQLite only cascades with foreign_keys on.
          await db().deleteFrom("blogPostTags").where("postId", "=", id).execute();
          await db().deleteFrom("blogPostStats").where("postId", "=", id).execute();
          await db().deleteFrom("blogPosts").where("id", "=", id).execute();
        });
      },
    },
    stats: {
      record: async (postId, day, depth) => {
        const col = depth === 0 ? "views" : (`d${depth}` as const);
        const bump = () => db().updateTable("blogPostStats").set((eb) => ({ [col]: eb(col, "+", 1) })).where("postId", "=", postId).where("day", "=", day);
        // Portable upsert: update, and insert when there was nothing to update.
        const res = await bump().executeTakeFirst();
        if (Number(res.numUpdatedRows) > 0) return;
        try {
          await db().insertInto("blogPostStats").values({ postId, day, views: 0, d25: 0, d50: 0, d75: 0, d100: 0, [col]: 1 }).execute();
        } catch {
          // Lost a race with a concurrent first count of the day; count it on the row that won.
          await bump().execute();
        }
      },
      totals: async (fromDay) => {
        const rows = await db()
          .selectFrom("blogPostStats")
          .select((eb) => [
            "postId",
            eb.fn.sum<number>("views").as("views"),
            eb.fn.sum<number>("d25").as("d25"),
            eb.fn.sum<number>("d50").as("d50"),
            eb.fn.sum<number>("d75").as("d75"),
            eb.fn.sum<number>("d100").as("d100"),
          ])
          .where("day", ">=", fromDay)
          .groupBy("postId")
          .execute();
        return new Map(rows.map((r) => [r.postId, { views: Number(r.views), d25: Number(r.d25), d50: Number(r.d50), d75: Number(r.d75), d100: Number(r.d100) }]));
      },
    },
  },

  guides: {
    list: async (filter = {}) => {
      let q = db().selectFrom("guides").selectAll();
      if (filter.cityId) q = q.where("cityId", "=", filter.cityId);
      if (filter.status) q = q.where("status", "=", filter.status);
      return loadGuides(await q.orderBy("updatedAt", "desc").orderBy("id").execute());
    },
    byId: async (id) => first(await loadGuides(await db().selectFrom("guides").selectAll().where("id", "=", id).execute())),
    bySlug: async (cityId, slug) =>
      first(await loadGuides(await db().selectFrom("guides").selectAll().where("cityId", "=", cityId).where("slug", "=", slug).execute())),
    insert: async (g) => {
      await withTransaction(async () => {
        await db().insertInto("guides").values(M.guideToRow(g)).execute();
        if (g.items.length) await db().insertInto("guideItems").values(g.items.map(M.guideItemToRow)).execute();
      });
      return (await sqlRepository.guides.byId(g.id))!;
    },
    update: async (id, patch, items) => {
      await withTransaction(async () => {
        const row: Record<string, unknown> = { ...patch };
        delete row.id;
        delete row.items;
        if ("faq" in patch) row.faq = JSON.stringify(patch.faq ?? []);
        if (Object.keys(row).length) await db().updateTable("guides").set(row).where("id", "=", id).execute();
        if (items) {
          await db().deleteFrom("guideItems").where("guideId", "=", id).execute();
          if (items.length) await db().insertInto("guideItems").values(items.map(M.guideItemToRow)).execute();
        }
      });
      return sqlRepository.guides.byId(id);
    },
    remove: async (id) => {
      await withTransaction(async () => {
        // Explicit: SQLite only cascades with foreign_keys on.
        await db().deleteFrom("guideItems").where("guideId", "=", id).execute();
        await db().deleteFrom("guides").where("id", "=", id).execute();
      });
    },
  },

  gatewayAccounts: {
    get: async (hostId) => {
      const r = await db().selectFrom("hostGatewayAccounts").selectAll().where("hostId", "=", hostId).executeTakeFirst();
      return r ? gatewayAccountFromRow(r) : null;
    },
    byWebhookToken: async (token) => {
      const r = await db().selectFrom("hostGatewayAccounts").selectAll().where("webhookToken", "=", token).executeTakeFirst();
      return r ? gatewayAccountFromRow(r) : null;
    },
    list: async () => (await db().selectFrom("hostGatewayAccounts").selectAll().execute()).map(gatewayAccountFromRow),
    upsert: async (a) => {
      const { hostId, createdAt, ...rest } = a;
      const row = { ...rest, enabled: a.enabled ? 1 : 0 };
      const res = await db().updateTable("hostGatewayAccounts").set(row).where("hostId", "=", hostId).executeTakeFirst();
      if (!Number(res.numUpdatedRows)) await db().insertInto("hostGatewayAccounts").values({ hostId, createdAt, ...row }).execute();
    },
    setEnabled: async (hostId, enabled, by, at) => {
      await db().updateTable("hostGatewayAccounts").set({ enabled: enabled ? 1 : 0, updatedBy: by, updatedAt: at }).where("hostId", "=", hostId).execute();
    },
  },

  payoutAccounts: {
    get: async (hostId) => {
      const r = await db().selectFrom("hostPayoutAccounts").selectAll().where("hostId", "=", hostId).executeTakeFirst();
      return r ? payoutAccountFromRow(r) : null;
    },
    list: async (hostIds) => {
      if (!hostIds.length) return new Map();
      const rows = await db().selectFrom("hostPayoutAccounts").selectAll().where("hostId", "in", hostIds).execute();
      return new Map(rows.map((r) => [r.hostId, payoutAccountFromRow(r)]));
    },
    upsert: async (hostId, a, by) => {
      const row = { method: a.method, holderName: a.holderName, accountNumber: a.accountNumber, ifsc: a.ifsc, bankName: a.bankName, upiId: a.upiId, updatedAt: a.updatedAt, updatedBy: by };
      const res = await db().updateTable("hostPayoutAccounts").set(row).where("hostId", "=", hostId).executeTakeFirst();
      if (Number(res.numUpdatedRows) === 0) await db().insertInto("hostPayoutAccounts").values({ hostId, ...row }).execute();
    },
  },

  payouts: {
    list: async (filter = {}) => {
      let q = db().selectFrom("payouts").selectAll();
      if (filter.hostId) q = q.where("hostId", "=", filter.hostId);
      return (await q.orderBy("paidOn", "desc").orderBy("createdAt", "desc").execute()).map(payoutFromRow);
    },
    byId: async (id) => {
      const r = await db().selectFrom("payouts").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? payoutFromRow(r) : null;
    },
    insert: async (p) => {
      await db()
        .insertInto("payouts")
        .values({
          ...p,
          gross: M.toPaise(p.gross),
          refunds: M.toPaise(p.refunds),
          deductions: M.toPaise(p.deductions),
          adjustment: M.toPaise(p.adjustment),
          amount: M.toPaise(p.amount),
        })
        .execute();
    },
    void: async (id, by, reason, at) => {
      await db().updateTable("payouts").set({ voidedAt: at, voidedBy: by, voidReason: reason }).where("id", "=", id).where("voidedAt", "is", null).execute();
    },
  },
};

const IMPORT_RUN_COLS = ["id", "source", "cityId", "status", "startedBy", "startedAt", "finishedAt", "progress", "error", "summary"] as const;
function importRunToRow(r: import("../types").ImportRun): import("@/db/tables").ImportRunsTable {
  return { ...r, progress: r.progress ? JSON.stringify(r.progress) : null, summary: r.summary ? JSON.stringify(r.summary) : null, snapshot: null };
}
function importRunFromRow(r: Omit<import("@/db/tables").ImportRunsTable, "snapshot">): import("../types").ImportRun {
  return {
    ...r,
    source: r.source as import("../types").ImportRun["source"],
    status: r.status as import("../types").ImportRun["status"],
    progress: r.progress ? JSON.parse(r.progress) : null,
    summary: r.summary ? JSON.parse(r.summary) : null,
  };
}

function eventFromRow(r: import("@/db/tables").BookingEventsTable): BookingEvent {
  let data: Record<string, unknown> = {};
  try {
    data = r.data ? (JSON.parse(r.data) as Record<string, unknown>) : {};
  } catch {}
  return { id: r.id, bookingId: r.bookingId, kind: r.kind as BookingEvent["kind"], actorUserId: r.actorUserId, actorRole: r.actorRole as BookingEvent["actorRole"], data, createdAt: r.createdAt };
}
function notificationFromRow(r: import("@/db/tables").NotificationsTable): NotificationRecord {
  return { ...r, audience: r.audience as NotificationRecord["audience"], channel: r.channel as NotificationRecord["channel"], status: r.status as NotificationRecord["status"] };
}

function payoutAccountFromRow(r: import("@/db/tables").HostPayoutAccountsTable): import("@/contracts").PayoutAccount {
  return { method: r.method as "bank" | "upi", holderName: r.holderName, accountNumber: r.accountNumber, ifsc: r.ifsc, bankName: r.bankName, upiId: r.upiId, updatedAt: r.updatedAt };
}

function payoutFromRow(r: import("@/db/tables").PayoutsTable): import("../types").PayoutRecord {
  return {
    ...r,
    bookings: Number(r.bookings),
    gross: M.fromPaise(r.gross),
    refunds: M.fromPaise(r.refunds),
    deductions: M.fromPaise(r.deductions),
    adjustment: M.fromPaise(r.adjustment),
    amount: M.fromPaise(r.amount),
    method: r.method as import("../types").PayoutRecord["method"],
  };
}

function revisionFromRow(r: import("@/db/tables").ListingRevisionsTable): import("../types").ListingRevision {
  return { ...r, kind: r.kind as "event" | "venue", status: r.status as "pending" | "approved" | "rejected", input: JSON.parse(r.input) };
}

async function loadBlogPosts(rows: import("@/db/tables").BlogPostsTable[]) {
  if (!rows.length) return [];
  const tags = await db().selectFrom("blogPostTags").selectAll().where("postId", "in", rows.map((r) => r.id)).execute();
  return rows.map((r) => M.blogPostFromRow(r, tags.filter((t) => t.postId === r.id)));
}

function blogTagRows(postId: string, tags: import("@/contracts").BlogTag[]) {
  return tags.map((t, i) => ({ postId, tag: t.name, tagSlug: t.slug, position: i }));
}

async function loadGuides(rows: import("@/db/tables").GuidesTable[]) {
  if (!rows.length) return [];
  const items = await db().selectFrom("guideItems").selectAll().where("guideId", "in", rows.map((r) => r.id)).orderBy("position").execute();
  return rows.map((r) => M.guideFromRow(r, items.filter((it) => it.guideId === r.id)));
}

function allAreas() {
  return cached("areas", async () => (await db().selectFrom("areas").selectAll().orderBy("name").execute()).map(M.areaFromRow));
}

/** Last createdAt (ms) written per booking, so same-millisecond booking events stay strictly ordered. */
const lastBookingEventMs = new Map<string, number>();

/** Diff-update a user's saved items / followed hosts so existing rows keep their timestamps (and order). */
async function syncLinks(table: "userSaved" | "userFollowing", col: "itemId" | "hostId", userId: string, wanted: string[], at: string) {
  const rows: { v: string; createdAt: string }[] = await (db() as any).selectFrom(table).select([`${col} as v`, "createdAt"]).where("userId", "=", userId).execute();
  const have = new Set(rows.map((r) => r.v));
  const want = new Set(wanted);
  const drop = [...have].filter((x) => !want.has(x));
  const add = [...want].filter((x) => !have.has(x));
  if (drop.length) await (db() as any).deleteFrom(table).where("userId", "=", userId).where(col, "in", drop).execute();
  // Links are read back ordered by createdAt, so each new one gets its own timestamp after every
  // existing link; equal timestamps would come back in primary-key (alphabetical) order instead.
  const base = Math.max(Date.parse(at) || Date.now(), ...rows.map((r) => (Date.parse(r.createdAt) || 0) + 1));
  if (add.length) await (db() as any).insertInto(table).values(add.map((v, i) => ({ userId, [col]: v, createdAt: new Date(base + i).toISOString() }))).execute();
}
const replaceSaved = (userId: string, items: string[], at: string) => syncLinks("userSaved", "itemId", userId, items, at);
const replaceFollowing = (userId: string, hosts: string[], at: string) => syncLinks("userFollowing", "hostId", userId, hosts, at);

// ---------- ratings ----------
const RATED_TABLE = { venue: "venues", listing: "listings", host: "hosts", place: "places" } as const;

/** Portable upsert of one (target, source) summary. Google keeps a link only (its terms forbid storing ratings). */
async function putSummary(s: import("@/contracts").RatingSummary) {
  const google = s.source === "google";
  const row = { rating: google ? null : s.rating, ratingCount: google ? 0 : s.ratingCount, sourceUrl: s.sourceUrl, fetchedAt: s.fetchedAt };
  const where = (q: any) => q.where("targetKind", "=", s.targetKind).where("targetId", "=", s.targetId).where("source", "=", s.source);
  const res = await where(db().updateTable("ratingSummaries").set(row)).executeTakeFirst();
  if (Number(res.numUpdatedRows) > 0) return;
  // MySQL reports 0 updated rows when nothing changed, so check before inserting.
  const exists = await where(db().selectFrom("ratingSummaries").select("source")).executeTakeFirst();
  if (!exists) await db().insertInto("ratingSummaries").values({ targetKind: s.targetKind, targetId: s.targetId, source: s.source, ...row }).execute();
}

/** Blend the target's summaries and write rating / rating_count onto the entity row. */
async function writeBlend(kind: import("@/contracts").ReviewTargetKind, targetId: string) {
  const blend = blendRatings(await sqlRepository.ratings.summaries(kind, targetId));
  await db().updateTable(RATED_TABLE[kind]).set({ rating: blend.rating, ratingCount: blend.ratingCount }).where("id", "=", targetId).execute();
  return blend;
}
