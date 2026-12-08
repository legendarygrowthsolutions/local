import type { Kysely } from "kysely";

/**
 * Brands and places.
 *
 * A brand is a host. Hosts gain `claimed`: 1 for every existing host (a real account runs it), 0 for
 * brands created from imported data (no members, can't list anything, hidden from every host list).
 *
 * A place is one physical location of a brand in a city (a restaurant branch, a lake, a hotel). It can
 * point at an existing sports venue (`venue_id`) so a venue can later be shown as a place with bookable
 * courts. Sources: Foursquare OS Places (`fsq_*`) and Google Places checks (`google_*`).
 *
 * Same portability rules as 0001 (ISO text times, JSON in text, varchar(255) keys, table-level FKs).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema.alterTable("hosts").addColumn("claimed", "integer", (c) => c.notNull().defaultTo(1)).execute();

  await db.schema
    .createTable("places")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("host_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("places_host_id_fk", ["host_id"], "hosts", ["id"])
    .addColumn("city_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("places_city_id_fk", ["city_id"], "cities", ["id"])
    .addColumn("area_id", txt) // no FK: an area can be merged away without losing the place
    .addColumn("slug", txt, (c) => c.notNull())
    .addColumn("name", txt, (c) => c.notNull())
    .addColumn("type", txt, (c) => c.notNull()) // PlaceType (src/lib/places.ts)
    .addColumn("address", "text")
    .addColumn("postcode", txt)
    .addColumn("lat", "double precision", (c) => c.notNull())
    .addColumn("lng", "double precision", (c) => c.notNull())
    .addColumn("phone", txt) // E.164
    .addColumn("website", "text")
    .addColumn("email", txt)
    .addColumn("instagram", txt)
    .addColumn("opening_hours", "text") // JSON OpeningHours | null (unknown)
    .addColumn("price_range", "integer") // 1–4 | null
    .addColumn("cuisines", "text", (c) => c.notNull()) // JSON string[]
    .addColumn("tags", "text", (c) => c.notNull()) // JSON string[]
    .addColumn("media", "text", (c) => c.notNull()) // JSON media ids
    .addColumn("description", "text") // our own words; null until written
    .addColumn("venue_id", txt)
    .addColumn("status", txt, (c) => c.notNull().defaultTo("unverified")) // unverified | verified | hidden
    .addColumn("source", txt, (c) => c.notNull()) // fsq | manual
    .addColumn("fsq_place_id", txt)
    .addColumn("fsq_categories", "text") // JSON string[] of the raw Foursquare labels
    .addColumn("fsq_refreshed_at", txt)
    .addColumn("google_place_id", txt)
    .addColumn("google_business_status", txt) // OPERATIONAL | CLOSED_TEMPORARILY | CLOSED_PERMANENTLY
    .addColumn("google_checked_at", txt)
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("updated_at", txt, (c) => c.notNull())
    .addUniqueConstraint("places_city_slug_uq", ["city_id", "slug"])
    .execute();
  // Several NULLs are allowed in a unique index on SQLite, Postgres and MySQL alike.
  await db.schema.createIndex("places_fsq_uq").unique().on("places").column("fsq_place_id").execute();
  // Not unique: two Foursquare rows can turn out to be the same Google place.
  await db.schema.createIndex("places_google_idx").on("places").column("google_place_id").execute();
  await db.schema.createIndex("places_city_type_idx").on("places").columns(["city_id", "type"]).execute();
  await db.schema.createIndex("places_host_idx").on("places").column("host_id").execute();
  await db.schema.createIndex("places_venue_idx").on("places").column("venue_id").execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("places").ifExists().execute();
  await db.schema.alterTable("hosts").dropColumn("claimed").execute();
}
