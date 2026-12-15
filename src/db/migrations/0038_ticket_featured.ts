import type { Kysely } from "kysely";

/**
 * `ticket_types.featured`: 1 = the organiser marked this ticket as featured. Guests see featured tickets first and
 * highlighted in the event's ticket list. Changes nothing about price, stock or who can buy.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("ticket_types").addColumn("featured", "integer", (c) => c.notNull().defaultTo(0)).execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("ticket_types").dropColumn("featured").execute();
}
