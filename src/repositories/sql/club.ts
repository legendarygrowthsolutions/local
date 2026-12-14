import "server-only";
import { db } from "@/db/client";
import type { ClubMembersTable } from "@/db/tables";
import type { ClubRepository } from "../types";

/** tonite membership rows (0031_club_members). */
export const clubRepository: ClubRepository = {
  async get(userId) {
    return ((await db().selectFrom("clubMembers").selectAll().where("userId", "=", userId).executeTakeFirst()) as ClubMembersTable | undefined) ?? null;
  },
  async upsert(row) {
    await db()
      .insertInto("clubMembers")
      .values(row)
      .onConflict((oc) => oc.column("userId").doUpdateSet({ cityId: row.cityId, source: row.source, bookingId: row.bookingId, consentText: row.consentText, joinedAt: row.joinedAt, leftAt: null }))
      .execute();
  },
  async leave(userId, at) {
    await db().updateTable("clubMembers").set({ leftAt: at }).where("userId", "=", userId).where("leftAt", "is", null).execute();
  },
  async countActive() {
    const r = await db().selectFrom("clubMembers").select((eb) => eb.fn.countAll<number>().as("n")).where("leftAt", "is", null).executeTakeFirst();
    return Number(r?.n ?? 0);
  },
};
