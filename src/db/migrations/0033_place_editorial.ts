import type { Kysely } from "kysely";

/**
 * Editorial content on a place page, written by admins (see contracts/place PlaceEditorialSchema):
 * - `places.editorial`: JSON { picks, mustTry, notes, testimonials }. Every part is optional; null =
 *   nothing written yet. Hosts can't edit it.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("places").addColumn("editorial", "text").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("places").dropColumn("editorial").execute();
}
