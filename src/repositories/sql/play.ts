import "server-only";
import type { PlaySession } from "@/contracts";
import { db, dialectName, withTransaction } from "@/db/client";
import { fromPaise, toPaise } from "@/db/mappers";
import type { PlaySessionsTable } from "@/db/tables";
import type { PlayRepository } from "../types";

/** Open games (0021_play_sessions). Portable query-builder SQL; the one dialect branch is "insert unless it exists". */

/* eslint-disable @typescript-eslint/no-explicit-any */

const fromRow = (r: PlaySessionsTable): PlaySession => ({
  ...r,
  spots: Number(r.spots),
  joined: Number(r.joined),
  totalCost: r.totalCost == null ? null : fromPaise(r.totalCost),
  status: r.status as PlaySession["status"],
});
const toRow = (s: PlaySession): PlaySessionsTable => ({ ...s, totalCost: s.totalCost == null ? null : toPaise(s.totalCost) });

export const playRepository: PlayRepository = {
  insert: async (s) => {
    await db().insertInto("playSessions").values(toRow(s)).execute();
    return s;
  },
  byId: async (id) => {
    const r = await db().selectFrom("playSessions").selectAll().where("id", "=", id).executeTakeFirst();
    return r ? fromRow(r) : null;
  },
  listUpcoming: async (cityId, sport, nowIso) =>
    (
      await db()
        .selectFrom("playSessions")
        .selectAll()
        .where("cityId", "=", cityId)
        .where("sport", "=", sport)
        .where("status", "=", "open")
        .where("endsAt", ">", nowIso)
        .orderBy("startsAt")
        .orderBy("id")
        .limit(200)
        .execute()
    ).map(fromRow),
  listUpcomingByVenue: async (venueId, nowIso) =>
    (await db().selectFrom("playSessions").selectAll().where("venueId", "=", venueId).where("status", "=", "open").where("endsAt", ">", nowIso).orderBy("startsAt").orderBy("id").limit(50).execute()).map(fromRow),
  countUpcomingByCity: async (cityId, nowIso) => {
    const rows = await db()
      .selectFrom("playSessions")
      .select((eb) => ["sport", eb.fn.countAll<number>().as("n")])
      .where("cityId", "=", cityId)
      .where("status", "=", "open")
      .where("endsAt", ">", nowIso)
      .groupBy("sport")
      .execute();
    return new Map(rows.map((r) => [r.sport, Number(r.n)]));
  },
  countUpcomingByHost: async (userId, nowIso) => {
    const r = await db()
      .selectFrom("playSessions")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("hostUserId", "=", userId)
      .where("status", "=", "open")
      .where("endsAt", ">", nowIso)
      .executeTakeFirst();
    return Number(r?.n ?? 0);
  },
  players: async (sessionIds) => {
    if (!sessionIds.length) return [];
    return db().selectFrom("playSessionPlayers").selectAll().where("sessionId", "in", sessionIds).orderBy("joinedAt").orderBy("userId").execute();
  },
  people: async (userIds) => {
    if (!userIds.length) return [];
    return db().selectFrom("users").select(["id", "name", "avatar", "phone"]).where("id", "in", userIds).execute();
  },
  join: (sessionId, userId, at) =>
    withTransaction(async () => {
      // The player row first: its primary key makes a repeat join a no-op instead of a second seat.
      const q = (db() as any).insertInto("playSessionPlayers").values({ sessionId, userId, joinedAt: at });
      const ins = await (dialectName() === "mysql" ? q.ignore() : q.onConflict((oc: any) => oc.doNothing())).executeTakeFirst();
      if (Number(ins?.numInsertedOrUpdatedRows ?? 0) === 0) return "already";
      // Then the seat: only while the game is open and has one left, decided by the database.
      const seat = await db()
        .updateTable("playSessions")
        .set((eb) => ({ joined: eb("joined", "+", 1) }))
        .where("id", "=", sessionId)
        .where("status", "=", "open")
        .whereRef("joined", "<", "spots")
        .executeTakeFirst();
      if (Number(seat.numUpdatedRows) > 0) return "joined";
      await db().deleteFrom("playSessionPlayers").where("sessionId", "=", sessionId).where("userId", "=", userId).execute();
      return "full";
    }),
  leave: (sessionId, userId) =>
    withTransaction(async () => {
      const del = await db().deleteFrom("playSessionPlayers").where("sessionId", "=", sessionId).where("userId", "=", userId).executeTakeFirst();
      if (Number(del.numDeletedRows) === 0) return false;
      await db()
        .updateTable("playSessions")
        .set((eb) => ({ joined: eb("joined", "-", 1) }))
        .where("id", "=", sessionId)
        .where("joined", ">", 0)
        .execute();
      return true;
    }),
  cancel: async (id) => {
    await db().updateTable("playSessions").set({ status: "cancelled" }).where("id", "=", id).execute();
  },
};
