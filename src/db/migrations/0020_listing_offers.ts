import type { Kysely } from "kysely";

/**
 * Where else an imported event is sold. One row per listing per platform, written by the event sync
 * (src/services/events-sync.ts) for every copy of the event it finds, not only the one whose details
 * the listing shows.
 * - `price_from`: lowest ticket price still on sale there, in paise; null = free entry.
 * - `sold_out`: 1 when every tier on that platform is sold out (`price_from` is then the lowest listed).
 * - `checked_at`: when the sync last saw this event on that platform.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("listing_offers")
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("source", "varchar(40)", (c) => c.notNull())
    .addColumn("url", "varchar(1000)", (c) => c.notNull())
    .addColumn("price_from", "integer")
    .addColumn("sold_out", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("checked_at", txt, (c) => c.notNull())
    .addPrimaryKeyConstraint("listing_offers_pk", ["listing_id", "source"])
    .execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("listing_offers").ifExists().execute();
}
