import type { Kysely } from "kysely";

/**
 * Reviews and ratings for venues, listings (events), hosts (brands) and places.
 *
 * - `reviews`: one review, written here (`source = internal`) or imported from another site. A court
 *   is not a review target of its own: a venue review may name one in `resource_id`.
 * - `rating_summaries`: one row per (target, source): the average and count that source reports.
 *   The `internal` row is recomputed from published internal reviews; external rows (e.g. KheloMore's
 *   overall rating) are stored as the source gives them. Google rows hold a link only: Google's terms
 *   don't let us keep its ratings or review text (see src/services/places-google.ts).
 * - `rating` / `rating_count` on venues, listings, hosts and places: the count-weighted blend of that
 *   entity's own summaries (no roll-up across entities), kept by the repository.
 *
 * Same portability rules as 0001. The target is polymorphic, so it has no foreign key.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;
const RATED = ["venues", "listings", "hosts", "places"] as const;

export async function up(db: Db) {
  await db.schema
    .createTable("reviews")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("target_kind", txt, (c) => c.notNull()) // venue | listing | host | place
    .addColumn("target_id", txt, (c) => c.notNull())
    .addColumn("resource_id", txt) // the court, on a venue review
    .addColumn("source", txt, (c) => c.notNull()) // internal | google | khelomore | district | bookmyshow | justdial | other
    .addColumn("source_url", "text") // the review or profile on the source site (e.g. a Google Business Profile link)
    .addColumn("source_ref", txt) // the source's own id for the review, for re-imports
    .addColumn("user_id", txt) // internal author
    .addColumn("booking_id", txt) // the booking an internal review was written for (verified)
    .addColumn("author_name", txt, (c) => c.notNull())
    .addColumn("author_avatar", "text")
    .addColumn("rating", "integer", (c) => c.notNull()) // 1–5
    .addColumn("title", txt)
    .addColumn("body", "text")
    .addColumn("published", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("published_at", txt)
    .addColumn("moderation_note", "text")
    .addColumn("reviewed_at", txt, (c) => c.notNull()) // when the author wrote it
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("updated_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("reviews_target_idx").on("reviews").columns(["target_kind", "target_id", "published"]).execute();
  await db.schema.createIndex("reviews_source_ref_uq").on("reviews").columns(["source", "source_ref"]).unique().execute();
  await db.schema.createIndex("reviews_user_idx").on("reviews").column("user_id").execute();

  await db.schema
    .createTable("rating_summaries")
    .addColumn("target_kind", txt, (c) => c.notNull())
    .addColumn("target_id", txt, (c) => c.notNull())
    .addColumn("source", txt, (c) => c.notNull())
    .addColumn("rating", "double precision") // null = link only (Google)
    .addColumn("rating_count", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("source_url", "text")
    .addColumn("fetched_at", txt, (c) => c.notNull())
    .addPrimaryKeyConstraint("rating_summaries_pk", ["target_kind", "target_id", "source"])
    .execute();

  for (const t of RATED) {
    await db.schema.alterTable(t).addColumn("rating", "double precision").execute();
    await db.schema.alterTable(t).addColumn("rating_count", "integer", (c) => c.notNull().defaultTo(0)).execute();
  }
}

export async function down(db: Db) {
  for (const t of RATED) {
    await db.schema.alterTable(t).dropColumn("rating_count").execute();
    await db.schema.alterTable(t).dropColumn("rating").execute();
  }
  await db.schema.dropTable("rating_summaries").ifExists().execute();
  await db.schema.dropTable("reviews").ifExists().execute();
}
