import "server-only";
import { db } from "@/db/client";
import type { GuestListMembersTable, GuestListsTable } from "@/db/tables";
import { GuestListPerksSchema, NO_PERKS, type GuestListPerks } from "@/contracts/guest-list";
import type { GuestList, GuestListMember, GuestListsRepository } from "../types";

/** Guest lists and the people on them (0042_guest_lists). */

const perksOf = (raw: string): GuestListPerks => {
  try {
    return GuestListPerksSchema.parse(JSON.parse(raw));
  } catch {
    return NO_PERKS;
  }
};
const listFromRow = (r: GuestListsTable): GuestList => ({ ...r, active: Number(r.active) === 1, sort: Number(r.sort), perks: perksOf(r.perks) });
const listToRow = (l: GuestList): GuestListsTable => ({ ...l, active: l.active ? 1 : 0, perks: JSON.stringify(l.perks) });

export const guestListsRepository: GuestListsRepository = {
  async byListing(listingId) {
    const rows = await db().selectFrom("guestLists").selectAll().where("listingId", "=", listingId).orderBy("sort").orderBy("createdAt").execute();
    return rows.map((r) => listFromRow(r as GuestListsTable));
  },
  async byId(id) {
    const r = await db().selectFrom("guestLists").selectAll().where("id", "=", id).executeTakeFirst();
    return r ? listFromRow(r as GuestListsTable) : null;
  },
  async insert(l) {
    await db().insertInto("guestLists").values(listToRow(l)).execute();
    return l;
  },
  async update(l) {
    const { id, ...rest } = listToRow(l);
    await db().updateTable("guestLists").set(rest).where("id", "=", id).execute();
    return l;
  },
  async remove(id) {
    await db().deleteFrom("guestListMembers").where("listId", "=", id).execute();
    await db().deleteFrom("guestLists").where("id", "=", id).execute();
  },
  members: {
    async byListing(listingId) {
      return (await db().selectFrom("guestListMembers").selectAll().where("listingId", "=", listingId).orderBy("createdAt").execute()) as GuestListMembersTable[] as GuestListMember[];
    },
    async byList(listId) {
      return (await db().selectFrom("guestListMembers").selectAll().where("listId", "=", listId).orderBy("createdAt").execute()) as GuestListMembersTable[] as GuestListMember[];
    },
    async byId(id) {
      return ((await db().selectFrom("guestListMembers").selectAll().where("id", "=", id).executeTakeFirst()) as GuestListMember | undefined) ?? null;
    },
    async insert(m) {
      await db().insertInto("guestListMembers").values(m).execute();
      return m;
    },
    async update(id, patch) {
      await db().updateTable("guestListMembers").set(patch).where("id", "=", id).execute();
    },
  },
};
