import "server-only";
import { normaliseCardUid, type FestivalConfig, type FoodBill, type LedgerEntry, type Listing, type TicketType } from "@/contracts";
import { sql } from "kysely";
import { db, dialectName, withTransaction } from "@/db/client";
import * as M from "@/db/mappers";
import type { Database } from "@/db/tables";
import type { FestivalRepository, OpsRequestRecord, Repository } from "../types";

/**
 * Festival tables (0017_festival). Everything here is portable query-builder SQL; the only dialect
 * branch is "insert unless it exists" / "insert or add", which MySQL spells differently.
 *
 * Why no try/catch around inserts (as `notifications.tryInsert` does): on Postgres a failed
 * statement aborts the whole transaction, and these run inside the staff request's transaction.
 * So duplicates are skipped by the statement itself and reported through the affected-row count.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

const parse = <V,>(v: string | null | undefined): V | null => {
  if (v == null || v === "") return null;
  try {
    return JSON.parse(v) as V;
  } catch {
    return null;
  }
};

/** INSERT that does nothing when the primary key (or a unique index) already has the row; true if it inserted. */
async function insertIfMissing<Tb extends keyof Database & string>(table: Tb, row: Database[Tb]): Promise<boolean> {
  const q = (db() as any).insertInto(table).values(row);
  const res = await (dialectName() === "mysql" ? q.ignore() : q.onConflict((oc: any) => oc.doNothing())).executeTakeFirst();
  return Number(res?.numInsertedOrUpdatedRows ?? 0) > 0;
}

function positive(n: number, what: string, whole: boolean) {
  if (!Number.isFinite(n) || n <= 0 || (whole && !Number.isInteger(n))) throw new Error(`${what} must be a positive ${whole ? "whole number" : "amount"} (got ${n})`);
}
/** Contract units → stored integer, refusing anything that isn't a positive amount of that unit. */
function stored(purse: string, amount: number) {
  positive(amount, `Amount for purse "${purse}"`, purse !== "cash");
  const v = M.purseToDb(purse, amount);
  if (v <= 0) throw new Error(`Amount for purse "${purse}" is too small (${amount})`);
  return v;
}

async function balanceOf(cardId: string, purse: string): Promise<number> {
  const r = await db().selectFrom("walletBalances").select("balance").where("cardId", "=", cardId).where("purse", "=", purse).executeTakeFirst();
  return r ? M.purseFromDb(purse, r.balance) : 0;
}

// A card's ledger rows are read back in time order; rows written in the same millisecond (fee +
// top-up + charge of one request) would tie. Keep each card's timestamps strictly increasing, in
// call order (same approach as booking events).
const lastLedgerMs = new Map<string, number>();

/**
 * Narrow a ledger query (`walletLedger as l` left-joined to `walletCards as c`) to what was typed.
 * Digits are an order number ("12" or "#12"), or part of a card number once there are 4 or more; they are
 * never looked for in the lines or the remark, where quantities and prices would match nearly every row.
 * Words match part of a card number, the lines or the remark. `items` is the stored JSON of the lines, so
 * a word that is also one of its keys ("name", "qty") matches every row with lines.
 */
function ledgerSearch(q: any, typed: string | undefined) {
  const text = typed?.trim().toLowerCase();
  if (!text) return q;
  // LIKE wildcards in what was typed are matched as themselves.
  const like = `%${text.replace(/[!%_]/g, (ch) => `!${ch}`)}%`;
  const has = (col: string) => sql<boolean>`lower(${sql.ref(col)}) like ${like} escape '!'`;
  const digits = /^#?\d{1,12}$/.test(text) ? text.replace("#", "") : null;
  return q.where((eb: any) =>
    eb.or(
      digits != null
        ? [...(digits.length <= 9 ? [eb("l.orderNo", "=", Number(digits))] : []), ...(!text.startsWith("#") && digits.length >= 4 ? [has("c.uid")] : [])]
        : [has("c.uid"), has("l.items"), has("l.note")],
    ),
  );
}
/** The refund rows pointing at these ledger ids. */
async function refundsOf(ids: string[]) {
  return ids.length ? (await db().selectFrom("walletLedger").selectAll().where("refId", "in", ids).where("type", "=", "refund").orderBy("createdAt").orderBy("id").execute()).map(M.ledgerFromRow) : [];
}

const page = (q: any, f: { limit?: number; offset?: number } | undefined) => {
  // OFFSET without LIMIT isn't portable, so an offset alone gets a generous limit.
  if (f?.limit != null || f?.offset != null) q = q.limit(f.limit ?? 100_000);
  if (f?.offset) q = q.offset(f.offset);
  return q;
};

export const festivalRepository: FestivalRepository = {
  entitlements: {
    byId: async (id) => {
      const r = await db().selectFrom("entitlements").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.entitlementFromRow(r) : null;
    },
    byBooking: async (bookingId) =>
      (await db().selectFrom("entitlements").selectAll().where("bookingId", "=", bookingId).orderBy("createdAt").orderBy("id").execute()).map(M.entitlementFromRow),
    byBookings: async (bookingIds) =>
      bookingIds.length
        ? (await db().selectFrom("entitlements").selectAll().where("bookingId", "in", bookingIds).orderBy("createdAt").orderBy("id").execute()).map(M.entitlementFromRow)
        : [],
    byUserListing: async (userId, listingId) =>
      (await db().selectFrom("entitlements").selectAll().where("userId", "=", userId).where("listingId", "=", listingId).orderBy("createdAt").orderBy("id").execute()).map(M.entitlementFromRow),
    byListing: async (listingId, filter = {}) => {
      let q = db().selectFrom("entitlements").selectAll().where("listingId", "=", listingId);
      if (filter.sessionId !== undefined) q = filter.sessionId === null ? q.where("sessionId", "is", null) : q.where("sessionId", "=", filter.sessionId);
      if (filter.kind) q = q.where("kind", "=", filter.kind);
      if (filter.itemKey) q = q.where("itemKey", "=", filter.itemKey);
      return (await q.orderBy("createdAt").orderBy("id").execute()).map(M.entitlementFromRow);
    },
    insertIfMissing: (e) => insertIfMissing("entitlements", M.entitlementToRow(e)),
    consume: async (id, qty) => {
      positive(qty, "Quantity", true);
      // The whole rule in one statement: concurrent uses can't take more than `qty` between them.
      const res = await db()
        .updateTable("entitlements")
        .set((eb) => ({ used: eb("used", "+", qty) }))
        .where("id", "=", id)
        .where((eb) => eb(eb("used", "+", qty), "<=", eb.ref("qty")))
        .executeTakeFirst();
      return Number(res.numUpdatedRows) > 0;
    },
    release: async (id, qty) => {
      positive(qty, "Quantity", true);
      const res = await db()
        .updateTable("entitlements")
        .set((eb) => ({ used: eb("used", "-", qty) }))
        .where("id", "=", id)
        .where("used", ">=", qty)
        .executeTakeFirst();
      return Number(res.numUpdatedRows) > 0;
    },
    revoke: (bookingId) =>
      withTransaction(async () => {
        // Each statement carries its own condition, so a unit used while this runs is never taken away.
        const del = await db().deleteFrom("entitlements").where("bookingId", "=", bookingId).where("used", "=", 0).executeTakeFirst();
        const cap = await db()
          .updateTable("entitlements")
          .set((eb) => ({ qty: eb.ref("used") }))
          .where("bookingId", "=", bookingId)
          .where("used", ">", 0)
          .where((eb) => eb("used", "<", eb.ref("qty")))
          .executeTakeFirst();
        return { removed: Number(del.numDeletedRows), capped: Number(cap.numUpdatedRows) };
      }),
  },

  redemptions: {
    insert: async (r) => {
      await db().insertInto("redemptions").values(M.redemptionToRow(r)).execute();
      return r;
    },
    listByListing: async (listingId, f = {}) => {
      let q = db().selectFrom("redemptions").selectAll().where("listingId", "=", listingId);
      if (f.day) q = q.where("day", "=", f.day);
      if (f.boothId) q = q.where("boothId", "=", f.boothId);
      if (f.operatorId) q = q.where("operatorId", "=", f.operatorId);
      if (f.cardId) q = q.where("cardId", "=", f.cardId);
      if (f.bookingId) q = q.where("bookingId", "=", f.bookingId);
      if (f.entitlementId) q = q.where("entitlementId", "=", f.entitlementId);
      if (f.kind) q = q.where("kind", "=", f.kind);
      return (await page(q.orderBy("createdAt", "desc").orderBy("id"), f).execute()).map(M.redemptionFromRow);
    },
    listByEntitlements: async (ids) =>
      ids.length ? (await db().selectFrom("redemptions").selectAll().where("entitlementId", "in", ids).orderBy("createdAt").orderBy("id").execute()).map(M.redemptionFromRow) : [],
    byRequest: async (listingId, requestId) =>
      (await db().selectFrom("redemptions").selectAll().where("requestId", "=", requestId).where("listingId", "=", listingId).orderBy("createdAt").orderBy("id").execute()).map(M.redemptionFromRow),
  },

  booths: {
    listByListing: async (listingId, opts = {}) => {
      let q = db().selectFrom("booths").selectAll().where("listingId", "=", listingId);
      if (opts.activeOnly) q = q.where("active", "=", 1);
      return (await q.orderBy("sort").orderBy("id").execute()).map(M.boothFromRow);
    },
    byId: async (id) => {
      const r = await db().selectFrom("booths").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.boothFromRow(r) : null;
    },
    insert: async (b) => {
      await db().insertInto("booths").values(M.boothToRow(b)).execute();
      return b;
    },
    update: async (id, patch) => {
      const row = M.boothPatch(patch);
      if (Object.keys(row).length) await db().updateTable("booths").set(row).where("id", "=", id).execute();
      return festivalRepository.booths.byId(id);
    },
    remove: async (id) => {
      await withTransaction(async () => {
        await db().deleteFrom("boothItems").where("boothId", "=", id).execute();
        await db().deleteFrom("booths").where("id", "=", id).execute();
      });
    },
    nextOrderNo: (id) =>
      withTransaction(async () => {
        // Bump first, read after: the update locks the row (Postgres/MySQL) or the database (SQLite) until
        // the transaction ends, so two counters charging at once get different numbers.
        await db().updateTable("booths").set((eb) => ({ lastOrderNo: eb("lastOrderNo", "+", 1) })).where("id", "=", id).execute();
        const r = await db().selectFrom("booths").select("lastOrderNo").where("id", "=", id).executeTakeFirstOrThrow();
        return Number(r.lastOrderNo);
      }),
  },

  boothItems: {
    listByListing: async (listingId, opts = {}) => {
      let q = db().selectFrom("boothItems").selectAll().where("listingId", "=", listingId);
      if (opts.activeOnly) q = q.where("active", "=", 1);
      return (await q.orderBy("boothId").orderBy("sort").orderBy("id").execute()).map(M.boothItemFromRow);
    },
    listByBooth: async (boothId, opts = {}) => {
      let q = db().selectFrom("boothItems").selectAll().where("boothId", "=", boothId);
      if (opts.activeOnly) q = q.where("active", "=", 1);
      return (await q.orderBy("sort").orderBy("id").execute()).map(M.boothItemFromRow);
    },
    byId: async (id) => {
      const r = await db().selectFrom("boothItems").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.boothItemFromRow(r) : null;
    },
    byIds: async (ids) => (ids.length ? (await db().selectFrom("boothItems").selectAll().where("id", "in", ids).execute()).map(M.boothItemFromRow) : []),
    insert: async (i) => {
      await db().insertInto("boothItems").values(M.boothItemToRow(i)).execute();
      return i;
    },
    update: async (id, patch) => {
      const row = M.boothItemPatch(patch);
      if (Object.keys(row).length) await db().updateTable("boothItems").set(row).where("id", "=", id).execute();
      return festivalRepository.boothItems.byId(id);
    },
    remove: async (id) => {
      await db().deleteFrom("boothItems").where("id", "=", id).execute();
    },
  },

  staff: {
    byListing: async (listingId) =>
      (await db().selectFrom("eventStaff").selectAll().where("listingId", "=", listingId).orderBy("createdAt").orderBy("id").execute()).map(M.staffFromRow),
    byId: async (id) => {
      const r = await db().selectFrom("eventStaff").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.staffFromRow(r) : null;
    },
    byPhone: async (phone) => (await db().selectFrom("eventStaff").selectAll().where("phone", "=", phone).orderBy("createdAt").orderBy("id").execute()).map(M.staffFromRow),
    byUser: async (userId) => (await db().selectFrom("eventStaff").selectAll().where("userId", "=", userId).orderBy("createdAt").orderBy("id").execute()).map(M.staffFromRow),
    byListingPhone: async (listingId, phone) => {
      const r = await db().selectFrom("eventStaff").selectAll().where("listingId", "=", listingId).where("phone", "=", phone).executeTakeFirst();
      return r ? M.staffFromRow(r) : null;
    },
    insert: async (s) => {
      await db().insertInto("eventStaff").values(M.staffToRow(s)).execute();
      return s;
    },
    update: async (id, patch) => {
      const row = M.staffPatch(patch);
      if (Object.keys(row).length) await db().updateTable("eventStaff").set(row).where("id", "=", id).execute();
      return festivalRepository.staff.byId(id);
    },
  },

  cards: {
    byUid: async (listingId, uid) => {
      const r = await db().selectFrom("walletCards").selectAll().where("listingId", "=", listingId).where("uid", "=", normaliseCardUid(uid)).executeTakeFirst();
      return r ? M.cardFromRow(r) : null;
    },
    byId: async (id) => {
      const r = await db().selectFrom("walletCards").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.cardFromRow(r) : null;
    },
    byIds: async (ids) => (ids.length ? (await db().selectFrom("walletCards").selectAll().where("id", "in", ids).execute()).map(M.cardFromRow) : []),
    byBooking: (bookingId) => festivalRepository.cards.byBookings([bookingId]),
    byBookings: async (bookingIds) =>
      bookingIds.length
        ? (await db().selectFrom("walletCards").selectAll().where("bookingId", "in", bookingIds).orderBy("issuedAt").orderBy("id").execute()).map(M.cardFromRow)
        : [],
    byUser: async (userId, listingId) => {
      let q = db().selectFrom("walletCards").selectAll().where("userId", "=", userId);
      if (listingId) q = q.where("listingId", "=", listingId);
      return (await q.orderBy("issuedAt").orderBy("id").execute()).map(M.cardFromRow);
    },
    listByListing: async (listingId) =>
      (await db().selectFrom("walletCards").selectAll().where("listingId", "=", listingId).orderBy("issuedAt").orderBy("id").execute()).map(M.cardFromRow),
    insert: async (c) => {
      const card = { ...c, uid: normaliseCardUid(c.uid) };
      await db().insertInto("walletCards").values(M.cardToRow(card)).execute();
      return card;
    },
    update: async (id, patch) => {
      const row = M.cardPatch(patch.uid === undefined ? patch : { ...patch, uid: normaliseCardUid(patch.uid) });
      if (Object.keys(row).length) await db().updateTable("walletCards").set(row).where("id", "=", id).execute();
      return festivalRepository.cards.byId(id);
    },
  },

  balances: {
    get: balanceOf,
    listByCard: (cardId) => festivalRepository.balances.listByCards([cardId]),
    listByCards: async (cardIds) =>
      cardIds.length
        ? (await db().selectFrom("walletBalances").selectAll().where("cardId", "in", cardIds).orderBy("cardId").orderBy("purse").execute()).map(M.balanceFromRow)
        : [],
    listByListing: async (listingId) =>
      (
        await db()
          .selectFrom("walletBalances as wb")
          .innerJoin("walletCards as c", "c.id", "wb.cardId")
          .select(["wb.cardId", "wb.purse", "wb.balance"])
          .where("c.listingId", "=", listingId)
          .orderBy("wb.cardId")
          .orderBy("wb.purse")
          .execute()
      ).map(M.balanceFromRow),
    credit: (cardId, purse, amount) =>
      withTransaction(async () => {
        const add = stored(purse, amount);
        // One "insert or add" statement: two first credits to a new purse can't lose one of them.
        const ins = db().insertInto("walletBalances").values({ cardId, purse, balance: add });
        if (dialectName() === "mysql") await ins.onDuplicateKeyUpdate({ balance: sql<number>`${sql.ref("balance")} + ${add}` }).execute();
        else await ins.onConflict((oc) => oc.columns(["cardId", "purse"]).doUpdateSet({ balance: sql<number>`${sql.ref("walletBalances.balance")} + ${add}` })).execute();
        return balanceOf(cardId, purse);
      }),
    debit: (cardId, purse, amount) =>
      withTransaction(async () => {
        const take = stored(purse, amount);
        // The check and the change are one statement, so a balance can't be spent twice or go below 0.
        const res = await db()
          .updateTable("walletBalances")
          .set((eb) => ({ balance: eb("balance", "-", take) }))
          .where("cardId", "=", cardId)
          .where("purse", "=", purse)
          .where("balance", ">=", take)
          .executeTakeFirst();
        return Number(res.numUpdatedRows) > 0 ? balanceOf(cardId, purse) : null;
      }),
  },

  ledger: {
    insert: async (e) => {
      const ms = Math.max(Date.parse(e.createdAt) || 0, (lastLedgerMs.get(e.cardId) ?? 0) + 1);
      lastLedgerMs.set(e.cardId, ms);
      const entry = { ...e, createdAt: new Date(ms).toISOString() };
      await db().insertInto("walletLedger").values(M.ledgerToRow(entry)).execute();
      return entry;
    },
    byId: async (id) => {
      const r = await db().selectFrom("walletLedger").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? M.ledgerFromRow(r) : null;
    },
    byRequest: async (listingId, requestId) =>
      (await db().selectFrom("walletLedger").selectAll().where("requestId", "=", requestId).where("listingId", "=", listingId).orderBy("createdAt").orderBy("id").execute()).map(M.ledgerFromRow),
    byRef: async (refId) => (await db().selectFrom("walletLedger").selectAll().where("refId", "=", refId).orderBy("createdAt").orderBy("id").execute()).map(M.ledgerFromRow),
    listByCard: async (cardId, limit = 20) =>
      (await db().selectFrom("walletLedger").selectAll().where("cardId", "=", cardId).orderBy("createdAt", "desc").orderBy("id").limit(limit).execute()).map(M.ledgerFromRow),
    listByListing: async (listingId, f = {}) => {
      let q = db().selectFrom("walletLedger").selectAll().where("listingId", "=", listingId);
      if (f.day) q = q.where("day", "=", f.day);
      if (f.boothId) q = q.where("boothId", "=", f.boothId);
      if (f.operatorId) q = q.where("operatorId", "=", f.operatorId);
      if (f.cardId) q = q.where("cardId", "=", f.cardId);
      if (f.bookingId) q = q.where("bookingId", "=", f.bookingId);
      if (f.purse) q = q.where("purse", "=", f.purse);
      if (f.types?.length) q = q.where("type", "in", f.types);
      return (await page(q.orderBy("createdAt", "desc").orderBy("id"), f).execute()).map(M.ledgerFromRow);
    },
    bills: async (listingId, f) => {
      // Aliased self-join and sub-select: typed loosely, like the other dialect helpers in this file.
      const scope = () => {
        let q = (db() as any).selectFrom("walletLedger as l").where("l.listingId", "=", listingId).where("l.boothId", "=", f.boothId).where("l.type", "=", "charge").where("l.purse", "=", "cash");
        if (f.day) q = q.where("l.day", "=", f.day);
        return q;
      };
      const refunded = (eb: any) => eb.exists(eb.selectFrom("walletLedger as r").select("r.id").whereRef("r.refId", "=", "l.id").where("r.type", "=", "refund"));
      const totals = async (q: any) => {
        const r = await q.select((eb: any) => [eb.fn.countAll().as("n"), eb.fn.sum("l.amount").as("amount")]).executeTakeFirst();
        return { n: Number(r?.n ?? 0), amount: Math.abs(M.purseFromDb("cash", Number(r?.amount ?? 0))) };
      };

      let matching = scope().leftJoin("walletCards as c", "c.id", "l.cardId");
      if (f.status === "refunded") matching = matching.where(refunded);
      else if (f.status === "paid") matching = matching.where((eb: any) => eb.not(refunded(eb)));
      matching = ledgerSearch(matching, f.q);

      const [all, back, count, found] = await Promise.all([
        totals(scope()),
        totals(scope().where(refunded)),
        matching.select((eb: any) => eb.fn.countAll().as("n")).executeTakeFirst(),
        matching.selectAll("l").select("c.uid as cardUid").orderBy("l.createdAt", "desc").orderBy("l.id").limit(f.limit).offset(f.offset).execute(),
      ]);
      const refunds = await refundsOf((found as { id: string }[]).map((r) => r.id));
      return {
        rows: (found as any[]).map(({ cardUid, ...r }) => ({ entry: M.ledgerFromRow(r), cardUid: cardUid ?? null, refund: refunds.find((x) => x.refId === r.id) ?? null })),
        total: Number(count?.n ?? 0),
        stats: { bills: all.n, gross: all.amount, refundedBills: back.n, refunded: back.amount },
      };
    },
    transactions: async (listingId, f) => {
      const scope = () => {
        let q = (db() as any).selectFrom("walletLedger as l").where("l.listingId", "=", listingId);
        if (f.day) q = q.where("l.day", "=", f.day);
        return q;
      };
      let matching = scope().leftJoin("walletCards as c", "c.id", "l.cardId");
      if (f.types?.length) matching = matching.where("l.type", "in", f.types);
      matching = ledgerSearch(matching, f.q);
      const [byType, count, found] = await Promise.all([
        scope().where("l.purse", "=", "cash").groupBy("l.type").select((eb: any) => ["l.type as type", eb.fn.countAll().as("n"), eb.fn.sum("l.amount").as("amount"), eb.fn.sum("l.collected").as("collected")]).execute(),
        matching.select((eb: any) => eb.fn.countAll().as("n")).executeTakeFirst(),
        matching.selectAll("l").select("c.uid as cardUid").orderBy("l.createdAt", "desc").orderBy("l.id").limit(f.limit).offset(f.offset).execute(),
      ]);
      const refunds = await refundsOf((found as { id: string; type: string }[]).filter((r) => r.type === "charge" || r.type === "credit_use").map((r) => r.id));
      return {
        rows: (found as any[]).map(({ cardUid, ...r }) => ({ entry: M.ledgerFromRow(r), cardUid: cardUid ?? null, refund: refunds.find((x) => x.refId === r.id) ?? null })),
        total: Number(count?.n ?? 0),
        money: (byType as any[]).map((r) => ({ type: r.type as LedgerEntry["type"], count: Number(r.n ?? 0), amount: M.purseFromDb("cash", Number(r.amount ?? 0)), collected: M.purseFromDb("cash", Number(r.collected ?? 0)) })),
      };
    },
  },

  opsRequests: {
    get: async (listingId, key): Promise<OpsRequestRecord | null> => {
      const r = await db().selectFrom("opsRequests").selectAll().where("listingId", "=", listingId).where("key", "=", key).executeTakeFirst();
      return r ? { listingId: r.listingId, key: r.key, kind: r.kind, result: parse<unknown>(r.result), operatorId: r.operatorId, createdAt: r.createdAt } : null;
    },
    claim: (r) => insertIfMissing("opsRequests", { listingId: r.listingId, key: r.key, kind: r.kind, result: null, operatorId: r.operatorId, createdAt: r.createdAt }),
    saveResult: async (listingId, key, result) => {
      await db().updateTable("opsRequests").set({ result: JSON.stringify(result ?? null) }).where("listingId", "=", listingId).where("key", "=", key).execute();
    },
  },

  foodBills: {
    insert: async (bill) => {
      await db().insertInto("foodBills").values(M.foodBillToRow(bill)).execute();
      if (bill.parts.length) await db().insertInto("foodBillParts").values(bill.parts.map((p) => M.foodBillPartToRow(p, bill))).execute();
      return bill;
    },
    byId: async (id) => {
      const r = await db().selectFrom("foodBills").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? (await withParts([r]))[0] : null;
    },
    refund: (id, r) =>
      withTransaction(async () => {
        // One conditional statement decides who cancels it: a second attempt updates nothing.
        const res = await db().updateTable("foodBills").set({ refundedAt: r.at, refundNote: r.note, refundedBy: r.operatorId, refundDay: r.day }).where("id", "=", id).where("refundedAt", "is", null).executeTakeFirst();
        if (Number(res.numUpdatedRows) === 0) return false;
        await db().updateTable("foodBillParts").set({ refunded: 1 }).where("billId", "=", id).execute();
        return true;
      }),
    listByListing: async (listingId, f = {}) => {
      let q = db().selectFrom("foodBills").selectAll().where("listingId", "=", listingId);
      if (f.day) q = q.where((eb) => eb.or([eb("day", "=", f.day!), eb("refundDay", "=", f.day!)]));
      if (f.operatorId) q = q.where((eb) => eb.or([eb("operatorId", "=", f.operatorId!), eb("refundedBy", "=", f.operatorId!)]));
      return withParts(await q.orderBy("createdAt").orderBy("id").execute());
    },
    page: async (listingId, f) => {
      let q = db().selectFrom("foodBills").selectAll().where("listingId", "=", listingId);
      if (f.counterId) q = q.where("boothId", "=", f.counterId);
      if (f.stallId) q = q.where("id", "in", db().selectFrom("foodBillParts").select("billId").where("boothId", "=", f.stallId));
      if (f.day) q = q.where("day", "=", f.day);
      // One booth's bills for a day (or the event): small enough to search and page here, the same on every database.
      const all = await withParts(await q.orderBy("createdAt", "desc").orderBy("billNo", "desc").orderBy("id").execute());
      const mine = (b: FoodBill) => (f.stallId ? b.parts.filter((p) => p.boothId === f.stallId) : b.parts);
      const text = (f.q ?? "").trim().toLowerCase();
      const digits = /^\d+$/.test(text);
      const hit = (b: FoodBill) => {
        if (!text) return true;
        if (digits) return String(b.billNo) === text || mine(b).some((p) => String(p.orderNo) === text) || (text.length >= 4 && (b.phone ?? "").includes(text));
        return [b.guestName, b.note, b.manual?.note, ...mine(b).flatMap((p) => p.items.map((i) => i.name))].some((v) => (v ?? "").toLowerCase().includes(text));
      };
      const rows = all.filter((b) => hit(b) && (f.status === "paid" ? !b.refund : f.status === "refunded" ? !!b.refund : true));
      return { bills: rows.slice(f.offset, f.offset + f.limit), total: rows.length, all };
    },
  },

  opsEvents: {
    insert: async (e) => {
      await db().insertInto("opsEvents").values(M.opsEventToRow(e)).execute();
      return e;
    },
    listByListing: async (listingId, f = {}) => {
      let q = db().selectFrom("opsEvents").selectAll().where("listingId", "=", listingId);
      if (f.kind) q = q.where("kind", "=", f.kind);
      if (f.cardId) q = q.where("cardId", "=", f.cardId);
      if (f.bookingId) q = q.where("bookingId", "=", f.bookingId);
      if (f.operatorId) q = q.where("operatorId", "=", f.operatorId);
      return (await page(q.orderBy("createdAt", "desc").orderBy("id"), f).execute()).map(M.opsEventFromRow);
    },
  },
};

/** Bills with their parts attached (one extra read for the lot). */
async function withParts(rows: Database["foodBills"][]): Promise<FoodBill[]> {
  if (!rows.length) return [];
  const parts: Database["foodBillParts"][] = [];
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 500) parts.push(...(await db().selectFrom("foodBillParts").selectAll().where("billId", "in", ids.slice(i, i + 500)).execute()));
  return rows.map((r) => M.foodBillFromRow(r, parts));
}

type ListingExtras = Pick<Repository["listings"], "setFestival" | "opsVersion" | "bumpOpsVersion" | "ticketTypeById" | "insertTicketType" | "updateTicketType" | "removeTicketType">;

const listingById = async (id: string): Promise<Listing | null> => {
  const r = await db().selectFrom("listings").selectAll().where("id", "=", id).executeTakeFirst();
  return r ? M.listingFromRow(r) : null;
};
const ticketById = async (id: string): Promise<TicketType | null> => {
  const r = await db().selectFrom("ticketTypes").selectAll().where("id", "=", id).executeTakeFirst();
  return r ? M.ticketFromRow(r) : null;
};

/** The festival parts of `repo.listings` (spread into it in ./index). */
export const festivalListingMethods: ListingExtras = {
  setFestival: async (listingId, config: FestivalConfig | null) => {
    await db().updateTable("listings").set({ festival: config ? JSON.stringify(config) : null, updatedAt: new Date().toISOString() }).where("id", "=", listingId).execute();
    return listingById(listingId);
  },
  opsVersion: async (listingId) => Number((await db().selectFrom("listings").select("opsVersion").where("id", "=", listingId).executeTakeFirst())?.opsVersion ?? 0),
  bumpOpsVersion: (listingId) =>
    withTransaction(async () => {
      // Deliberately leaves `updated_at` alone: a menu price change isn't a change to the public page.
      await db().updateTable("listings").set((eb) => ({ opsVersion: eb("opsVersion", "+", 1) })).where("id", "=", listingId).execute();
      return festivalListingMethods.opsVersion(listingId);
    }),
  ticketTypeById: ticketById,
  insertTicketType: (t, sort) =>
    withTransaction(async () => {
      let at = sort;
      if (at === undefined) {
        const last = await db().selectFrom("ticketTypes").select((eb) => eb.fn.max("sort").as("m")).where("listingId", "=", t.listingId).executeTakeFirst();
        at = last?.m == null ? 0 : Number(last.m) + 1;
      }
      await db().insertInto("ticketTypes").values(M.ticketToRow(t, at)).execute();
      return (await ticketById(t.id))!;
    }),
  updateTicketType: async (id, patch) => {
    const row = M.ticketPatch(patch);
    if (Object.keys(row).length) await db().updateTable("ticketTypes").set(row).where("id", "=", id).execute();
    return ticketById(id);
  },
  removeTicketType: async (id) => {
    await db().deleteFrom("ticketTypes").where("id", "=", id).execute();
  },
};
