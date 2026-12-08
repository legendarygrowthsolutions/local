import type { Kysely } from "kysely";

/**
 * City guides ("Top 15 things to do in Nagpur"): an editor-written intro and FAQ around an ordered
 * list of items. An item is a live listing, a venue, or a free-form place that isn't on the platform.
 * Same portability rules as 0001 (ISO text times, JSON in text, varchar(255) keys, table-level FKs).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("guides")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("city_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("guides_city_id_fk", ["city_id"], "cities", ["id"])
    .addColumn("slug", txt, (c) => c.notNull())
    .addColumn("title", txt, (c) => c.notNull())
    .addColumn("intro", "text", (c) => c.notNull())
    .addColumn("category_id", txt)
    .addColumn("status", txt, (c) => c.notNull().defaultTo("draft")) // draft | published
    .addColumn("author_name", txt, (c) => c.notNull())
    .addColumn("cover_media_id", txt)
    .addColumn("faq", "text", (c) => c.notNull()) // JSON [{ q, a }]
    .addColumn("published_at", txt)
    .addColumn("updated_at", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .addUniqueConstraint("guides_city_slug_uq", ["city_id", "slug"])
    .execute();
  await db.schema.createIndex("guides_city_status_idx").on("guides").columns(["city_id", "status"]).execute();

  await db.schema
    .createTable("guide_items")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("guide_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("guide_items_guide_id_fk", ["guide_id"], "guides", ["id"], (cb) => cb.onDelete("cascade"))
    .addColumn("position", "integer", (c) => c.notNull())
    .addColumn("kind", txt, (c) => c.notNull()) // listing | venue | place
    // No FKs on the targets: a listing that's taken down simply stops rendering in the guide.
    .addColumn("listing_id", txt)
    .addColumn("venue_id", txt)
    // Free-form place (kind = place)
    .addColumn("name", txt)
    .addColumn("area_id", txt)
    .addColumn("address", "text")
    .addColumn("lat", "double precision")
    .addColumn("lng", "double precision")
    .addColumn("maps_url", "text")
    // "Why it's here", for every kind
    .addColumn("blurb", "text", (c) => c.notNull())
    .addColumn("image_media_id", txt)
    .execute();
  await db.schema.createIndex("guide_items_guide_idx").on("guide_items").columns(["guide_id", "position"]).execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("guide_items").ifExists().execute();
  await db.schema.dropTable("guides").ifExists().execute();
}
