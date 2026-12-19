import type { Kysely } from "kysely";

/**
 * An imported event that is now sold on tonite (Superadmin → Listing moderation → "Sold on tonite"). The organiser
 * lists the event here with real tickets; an admin links the copy the event sync imported from another platform to it.
 * - `imported_id`: the imported listing (`l_imp1_…`). It is set to draft while linked, so it drops out of discovery,
 *   and its old address redirects to `listing_id`.
 * - `listing_id`: the organiser's listing that takes the bookings.
 * - `urls`: JSON array of the platform addresses the imported copy came from (its own and every offer's), so the sync
 *   never imports the event again from any of them.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("listing_sold_here")
    .addColumn("imported_id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("urls", "text", (c) => c.notNull())
    .addColumn("created_by", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("listing_sold_here_listing_idx").on("listing_sold_here").column("listing_id").execute();
}

export async function down(db: Db) {
  await db.schema.dropIndex("listing_sold_here_listing_idx").ifExists().execute();
  await db.schema.dropTable("listing_sold_here").ifExists().execute();
}
