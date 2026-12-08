import type { Kysely } from "kysely";

/**
 * Public contact details a host shows on their brand page (/b/<slug>):
 * - public_phone: opt-in number for calls/WhatsApp. Kept apart from contact_phone (the private account contact).
 * - links: JSON { youtube?, facebook?, x? }, each a handle or a URL.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("hosts").addColumn("public_phone", "varchar(255)").execute();
  await db.schema.alterTable("hosts").addColumn("links", "text").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("hosts").dropColumn("links").execute();
  await db.schema.alterTable("hosts").dropColumn("public_phone").execute();
}
