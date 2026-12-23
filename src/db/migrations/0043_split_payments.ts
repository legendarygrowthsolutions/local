import type { Kysely } from "kysely";

/**
 * Payments made partly in cash and partly by UPI: the method column says `split` and `cash_part` holds the paise that
 * came in as cash (the rest is UPI). Null on every payment made one way. See lib/split-payment.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const TABLES = ["bookings", "wallet_ledger", "food_bills"] as const;

export async function up(db: Db) {
  for (const t of TABLES) await db.schema.alterTable(t).addColumn("cash_part", "integer").execute();
}

export async function down(db: Db) {
  for (const t of TABLES) await db.schema.alterTable(t).dropColumn("cash_part").execute();
}
