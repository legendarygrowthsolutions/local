import type { Kysely } from "kysely";

/**
 * Guest lists, and a title per day on multi-day add-ons.
 *
 * - `ticket_types.day_title`: what one day of an add-on is when the days differ (the film showing that day). The
 *   ticket's `name` already carries it ("Movie Night: Inception"); this column lets the setup screen show the item's
 *   own name and the title apart. Null = the day has no title of its own.
 * - `guest_lists`: named lists an organiser keeps for one event ("VIP", "Press", "Friends of the band"). Each has its
 *   own perks (`perks`, JSON GuestListPerks): free entry on chosen days, free add-ons, and discounts on tickets and at
 *   the food stalls. `tag` is the member tag everyone on the list carries, which is how the discounts reach them
 *   (`ticket_rule_id` / `stall_rule_id` are the discount rules the list keeps for that tag).
 * - `guest_list_members`: one row per person on a list, by mobile number. `booking_id` is the complimentary booking
 *   that holds their free entry and add-ons (null when the list gives none). Removing someone keeps the row
 *   (`removed_at`), so adding the number again brings it back.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema.alterTable("ticket_types").addColumn("day_title", "varchar(80)").execute();

  await db.schema
    .createTable("guest_lists")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("guest_lists_listing_fk", ["listing_id"], "listings", ["id"], (cb) => cb.onDelete("cascade"))
    .addColumn("host_id", txt, (c) => c.notNull())
    .addColumn("name", txt, (c) => c.notNull())
    .addColumn("tag", txt, (c) => c.notNull())
    .addColumn("perks", "text", (c) => c.notNull())
    .addColumn("ticket_rule_id", txt)
    .addColumn("stall_rule_id", txt)
    .addColumn("active", "integer", (c) => c.notNull().defaultTo(1))
    .addColumn("sort", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("created_by", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("guest_lists_listing_idx").on("guest_lists").columns(["listing_id", "sort"]).execute();

  await db.schema
    .createTable("guest_list_members")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("list_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("guest_list_members_list_fk", ["list_id"], "guest_lists", ["id"], (cb) => cb.onDelete("cascade"))
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("phone", txt, (c) => c.notNull())
    .addColumn("name", txt)
    .addColumn("booking_id", txt)
    .addColumn("added_by", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("removed_at", txt)
    .execute();
  await db.schema.createIndex("guest_list_members_list_phone_idx").unique().on("guest_list_members").columns(["list_id", "phone"]).execute();
  await db.schema.createIndex("guest_list_members_listing_idx").on("guest_list_members").columns(["listing_id", "phone"]).execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("guest_list_members").ifExists().execute();
  await db.schema.dropTable("guest_lists").ifExists().execute();
  await db.schema.alterTable("ticket_types").dropColumn("day_title").execute();
}
