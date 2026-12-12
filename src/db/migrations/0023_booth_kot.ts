import type { Kysely } from "kysely";

/**
 * Order numbers and kitchen order tickets (KOT) at food stalls.
 * - `booths.kot_mode`: "off" | "manual" (a Print button after each charge) | "auto" (print dialog opens by itself).
 * - `booths.kot_copies`: how many tickets one print makes (1–3), e.g. kitchen + customer.
 * - `booths.last_order_no`: the stall's last order number. It runs for the whole festival (never resets
 *   by day); the charge takes the next one in its own transaction, so two counters can't share a number.
 * - `wallet_ledger.order_no`: the order number of a food charge, copied to its refund. Null = none
 *   (other rows, and every charge before this migration).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("booths").addColumn("kot_mode", "varchar(10)", (c) => c.notNull().defaultTo("off")).execute();
  await db.schema.alterTable("booths").addColumn("kot_copies", "integer", (c) => c.notNull().defaultTo(1)).execute();
  await db.schema.alterTable("booths").addColumn("last_order_no", "integer", (c) => c.notNull().defaultTo(0)).execute();
  await db.schema.alterTable("wallet_ledger").addColumn("order_no", "integer").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("wallet_ledger").dropColumn("order_no").execute();
  await db.schema.alterTable("booths").dropColumn("last_order_no").execute();
  await db.schema.alterTable("booths").dropColumn("kot_copies").execute();
  await db.schema.alterTable("booths").dropColumn("kot_mode").execute();
}
