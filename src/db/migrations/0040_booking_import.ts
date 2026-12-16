import type { Kysely } from "kysely";

/**
 * Bookings brought in from a spreadsheet (host console → an event's Bookings → Import bookings):
 * - `sold_via`: where the organiser says it was sold ("BookMyShow", "Box office"); shown with the booking.
 * - `external_ref`: that site's order number, when the sheet gave one. With `sold_via` it stops the same order
 *   being imported twice.
 * - `import_id`: the upload it came in with (one per confirmed import).
 * - `import_row`: a fingerprint of the row (mobile, tickets, amount, source, reference), so the same row in a
 *   later upload is recognised and skipped.
 * All null on bookings made any other way.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("bookings").addColumn("sold_via", "varchar(60)").execute();
  await db.schema.alterTable("bookings").addColumn("external_ref", "varchar(80)").execute();
  await db.schema.alterTable("bookings").addColumn("import_id", "varchar(40)").execute();
  await db.schema.alterTable("bookings").addColumn("import_row", "varchar(64)").execute();
  await db.schema.createIndex("bookings_import_idx").on("bookings").column("import_id").execute();
}

export async function down(db: Db) {
  await db.schema.dropIndex("bookings_import_idx").execute();
  for (const c of ["import_row", "import_id", "external_ref", "sold_via"]) await db.schema.alterTable("bookings").dropColumn(c).execute();
}
