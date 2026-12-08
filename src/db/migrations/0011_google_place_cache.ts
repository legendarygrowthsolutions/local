import type { Kysely } from "kysely";

/**
 * Short-lived cache of Google Places (New) Details responses, keyed by Google place id.
 *
 * Google's terms: a place id may be stored indefinitely; everything else (rating, reviews, hours…)
 * at most 30 days. Rows older than that are treated as missing and refetched, and pruned by
 * `pruneGooglePlaceCache` (src/services/places-google.ts). Nothing here is ever copied into `places`
 * or into schema.org markup.
 *
 * Same portability rules as 0001 (ISO text times, JSON in text, varchar(255) keys, table-level FKs).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("google_place_cache")
    .addColumn("google_place_id", txt, (c) => c.primaryKey())
    .addColumn("fields", txt, (c) => c.notNull()) // the field mask the payload was fetched with (sorted, comma-joined)
    .addColumn("payload", "text", (c) => c.notNull()) // JSON response body
    .addColumn("fetched_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("google_place_cache_fetched_idx").on("google_place_cache").column("fetched_at").execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("google_place_cache").ifExists().execute();
}
