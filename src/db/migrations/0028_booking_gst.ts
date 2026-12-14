import type { Kysely } from "kysely";

/**
 * Ticket GST kept on each booking, so receipts, re-pricing, refunds and payouts never depend on the
 * ticket's current setting (see 0027_ticket_gst).
 * - `bookings.gst_on_tickets`: paise; 0 = none.
 * - `booking_items.gst_rate`: hundredths of a percent charged on that line (1800 = 18%); 0 = none.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("bookings").addColumn("gst_on_tickets", "integer", (c) => c.notNull().defaultTo(0)).execute();
  await db.schema.alterTable("booking_items").addColumn("gst_rate", "integer", (c) => c.notNull().defaultTo(0)).execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("booking_items").dropColumn("gst_rate").execute();
  await db.schema.alterTable("bookings").dropColumn("gst_on_tickets").execute();
}
