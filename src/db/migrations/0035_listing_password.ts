import type { Kysely } from "kysely";

/**
 * Optional password on a private event's share link.
 * `listings.password_hash` holds a salted scrypt hash (see src/lib/password.ts); NULL = no password.
 * Only repo.listings.setPasswordHash writes it, and it never leaves the server: listings carry
 * `hasPassword` instead.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("listings").addColumn("password_hash", "text").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("listings").dropColumn("password_hash").execute();
}
