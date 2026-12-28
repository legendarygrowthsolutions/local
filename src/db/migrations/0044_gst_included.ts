import type { Kysely } from "kysely";

/**
 * Ticket prices that already include GST (see 0027_ticket_gst for GST added on top).
 * - `ticket_types.gst_inclusive`: 1 = `gst_rate` is inside the price; 0 = added at checkout.
 * - `booking_items.gst_inclusive`: the same, copied when booked.
 * - `bookings.gst_in_tickets`: paise of GST inside what was paid for the tickets; 0 = none. Never added to the total.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("ticket_types").addColumn("gst_inclusive", "integer", (c) => c.notNull().defaultTo(0)).execute();
  await db.schema.alterTable("booking_items").addColumn("gst_inclusive", "integer", (c) => c.notNull().defaultTo(0)).execute();
  await db.schema.alterTable("bookings").addColumn("gst_in_tickets", "integer", (c) => c.notNull().defaultTo(0)).execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("bookings").dropColumn("gst_in_tickets").execute();
  await db.schema.alterTable("booking_items").dropColumn("gst_inclusive").execute();
  await db.schema.alterTable("ticket_types").dropColumn("gst_inclusive").execute();
}
