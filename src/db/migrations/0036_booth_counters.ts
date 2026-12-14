import type { Kysely } from "kysely";

/**
 * Recharge counters, event stalls and entry gates.
 * - `booths.receipt_mode`: "off" | "manual" (a Print button after each top-up / sale) | "auto" (print straight away).
 *   Used by top-up counters and the box office.
 * - `booths.credits_per_tap`: how many credits one tap takes by default at a gate or an event stall.
 * - `booths.buy_when_short`: 1 = a card short of credits buys the missing ones with its money on the same tap
 *   (what stalls did before this migration, so existing booths keep doing it); 0 = the tap is refused.
 *
 * Entry mode and the public wallet page are settings inside `listings.festival` (JSON); member tags that come
 * with a pass are inside `ticket_types.includes` (JSON). Neither needs a column.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("booths").addColumn("receipt_mode", "varchar(10)", (c) => c.notNull().defaultTo("off")).execute();
  await db.schema.alterTable("booths").addColumn("credits_per_tap", "integer", (c) => c.notNull().defaultTo(1)).execute();
  await db.schema.alterTable("booths").addColumn("buy_when_short", "integer", (c) => c.notNull().defaultTo(1)).execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("booths").dropColumn("buy_when_short").execute();
  await db.schema.alterTable("booths").dropColumn("credits_per_tap").execute();
  await db.schema.alterTable("booths").dropColumn("receipt_mode").execute();
}
