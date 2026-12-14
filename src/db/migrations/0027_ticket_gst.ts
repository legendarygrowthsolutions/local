import type { Kysely } from "kysely";

/**
 * GST on event tickets, added on top of the ticket price at checkout.
 * - `ticket_types.gst_rate`: hundredths of a percent (1800 = 18%); 0 = no GST.
 * The amount charged is kept on the booking (`price.gstOnTickets`, and `gstPct` on each item), so a
 * later change to the ticket never changes what an existing booking paid.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("ticket_types").addColumn("gst_rate", "integer", (c) => c.notNull().defaultTo(0)).execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("ticket_types").dropColumn("gst_rate").execute();
}
