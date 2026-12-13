import type { Kysely } from "kysely";

/**
 * Per-event terms & conditions.
 * - `listings.terms`: JSON ListingTerms ({ doc, requireAccept }, contracts/rich-text). The text is a
 *   document tree, never HTML. Null = the event has no terms of its own.
 * - `bookings.terms_accepted_at`: when the guest ticked "I agree" at checkout (ISO, UTC). Null = the
 *   listing didn't ask, or the booking was made by the host.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("listings").addColumn("terms", "text").execute();
  await db.schema.alterTable("bookings").addColumn("terms_accepted_at", "varchar(255)").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("bookings").dropColumn("terms_accepted_at").execute();
  await db.schema.alterTable("listings").dropColumn("terms").execute();
}
