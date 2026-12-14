import type { Kysely } from "kysely";

/**
 * tonite membership ("the club"): free, site-wide, one row per user who joined.
 * It is a marketing consent record, so it keeps what they agreed to and where:
 * - `consent_text`: the exact words shown next to the Join button.
 * - `source`: where they joined ("join_page", "booking_done").
 * - `booking_id`: the booking they had just made, when joined from the confirmation page.
 * - `left_at`: set when they leave; joining again clears it and updates `joined_at`.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("club_members")
    .addColumn("user_id", txt, (c) => c.primaryKey())
    .addForeignKeyConstraint("club_members_user_fk", ["user_id"], "users", ["id"], (cb) => cb.onDelete("cascade"))
    .addColumn("city_id", txt)
    .addColumn("source", txt, (c) => c.notNull())
    .addColumn("booking_id", txt)
    .addColumn("consent_text", "text", (c) => c.notNull())
    .addColumn("joined_at", txt, (c) => c.notNull())
    .addColumn("left_at", txt)
    .execute();
  await db.schema.createIndex("club_members_joined_idx").on("club_members").columns(["joined_at"]).execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("club_members").ifExists().execute();
}
