import type { Kysely } from "kysely";

/**
 * Vendor details on food stalls.
 * `booths.vendor`: JSON `{ businessName, gstin, fssai, contactName, phone }`, every field nullable.
 * Null = nothing recorded (every stall before this migration).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("booths").addColumn("vendor", "text").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("booths").dropColumn("vendor").execute();
}
