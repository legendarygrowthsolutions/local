import type { Kysely } from "kysely";

/**
 * `ticket_types.section`: the heading the organiser files this ticket under in the event's ticket list
 * ("Rides", "Passes"). Null = not in a section. Display only: nothing about price, stock or buying changes.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("ticket_types").addColumn("section", "varchar(40)").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("ticket_types").dropColumn("section").execute();
}
