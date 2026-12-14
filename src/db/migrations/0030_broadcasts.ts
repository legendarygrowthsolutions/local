import type { Kysely } from "kysely";

/**
 * Admin broadcasts: one row per message sent from /admin/broadcasts. The messages themselves are
 * `user_notifications` rows (kind "broadcast" / "promo", dedupe key "bc:<id>").
 * - `audience`: JSON, see BroadcastAudienceSchema.
 * - `recipients`: how many inboxes it reached when sent.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("broadcasts")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("kind", txt, (c) => c.notNull())
    .addColumn("title", txt, (c) => c.notNull())
    .addColumn("body", "text")
    .addColumn("href", txt)
    .addColumn("audience", "text", (c) => c.notNull())
    .addColumn("audience_label", txt, (c) => c.notNull())
    .addColumn("recipients", "integer", (c) => c.notNull())
    .addColumn("sent_by", txt)
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("broadcasts_created_idx").on("broadcasts").columns(["created_at"]).execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("broadcasts").ifExists().execute();
}
