import type { Kysely } from "kysely";

/**
 * In-app inbox: one row per message shown to a signed-in user (guests about their bookings, host
 * teams about bookings on their listings). Separate from `notifications`, which logs SMS / WhatsApp /
 * email attempts per phone number or address.
 * - `dedupe_key` + `user_id` is unique, so a repeated booking event writes nothing twice.
 * - `read_at` null = unread.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("user_notifications")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("user_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("user_notifications_user_fk", ["user_id"], "users", ["id"], (cb) => cb.onDelete("cascade"))
    .addColumn("kind", txt, (c) => c.notNull())
    .addColumn("dedupe_key", txt, (c) => c.notNull())
    .addColumn("title", txt, (c) => c.notNull())
    .addColumn("body", "text")
    .addColumn("href", txt)
    .addColumn("booking_id", txt)
    .addColumn("read_at", txt)
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("user_notifications_dedupe_uq").unique().on("user_notifications").columns(["user_id", "dedupe_key"]).execute();
  await db.schema.createIndex("user_notifications_user_idx").on("user_notifications").columns(["user_id", "created_at"]).execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("user_notifications").ifExists().execute();
}
