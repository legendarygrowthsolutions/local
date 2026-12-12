import type { Kysely } from "kysely";

/**
 * GST at food stalls.
 * - `booths.gst_rate`: hundredths of a percent (500 = 5%); 0 = no GST.
 *   `booths.gst_inclusive`: 1 = menu prices include GST, 0 = GST is added on top of the bill.
 * - `wallet_ledger.tax`: JSON `{ rate, inclusive, taxable, gst }` (rupees) saved on each charge and
 *   copied to its refund, so reports never depend on what the stall's setting is later.
 *   Null = no GST on that row (everything before this migration).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("booths").addColumn("gst_rate", "integer", (c) => c.notNull().defaultTo(0)).execute();
  await db.schema.alterTable("booths").addColumn("gst_inclusive", "integer", (c) => c.notNull().defaultTo(1)).execute();
  await db.schema.alterTable("wallet_ledger").addColumn("tax", "text").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("wallet_ledger").dropColumn("tax").execute();
  await db.schema.alterTable("booths").dropColumn("gst_inclusive").execute();
  await db.schema.alterTable("booths").dropColumn("gst_rate").execute();
}
