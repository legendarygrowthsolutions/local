import type { Kysely } from "kysely";

/**
 * Discount rules and member tags (rules and maths in src/lib/discounts/engine.ts).
 * - `discount_rules`: `host_id` null = a platform rule (superadmin); `listing_id` null = every event of
 *   that organiser. `value` is hundredths of a percent for "pct" rules and paise for "flat" ones;
 *   `max_discount` is paise. `booth_ids` is a JSON list (null = every food stall).
 * - `member_tags`: one row per person (phone) per tag per organiser; `host_id` '' = given by the platform.
 * - `bookings.discount_rule`: JSON of the rule applied automatically to an online booking, with who
 *   pays for it (`fundedBy` "host" | "platform"). Null = none (or a coupon: see `coupon_code`).
 * - `wallet_ledger.discount`: JSON `{ ruleId, name, kind, value, audience, tag, amount }` saved on a
 *   charge and copied to its refund. Null = no discount.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("discount_rules")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("host_id", txt)
    .addColumn("listing_id", txt)
    .addColumn("name", txt, (c) => c.notNull())
    .addColumn("active", "integer", (c) => c.notNull().defaultTo(1))
    .addColumn("target", "varchar(20)", (c) => c.notNull())
    .addColumn("booth_ids", "text")
    .addColumn("kind", "varchar(10)", (c) => c.notNull())
    .addColumn("value", "integer", (c) => c.notNull())
    .addColumn("max_discount", "integer")
    .addColumn("audience", "varchar(20)", (c) => c.notNull())
    .addColumn("tag", "varchar(60)")
    .addColumn("created_by", txt)
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("updated_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("discount_rules_host_idx").on("discount_rules").columns(["host_id", "listing_id"]).execute();

  await db.schema
    .createTable("member_tags")
    .addColumn("host_id", "varchar(100)", (c) => c.notNull())
    .addColumn("phone", "varchar(20)", (c) => c.notNull())
    .addColumn("tag", "varchar(60)", (c) => c.notNull())
    .addColumn("name", txt)
    .addColumn("created_by", txt)
    .addColumn("created_at", txt, (c) => c.notNull())
    .addPrimaryKeyConstraint("member_tags_pk", ["host_id", "phone", "tag"])
    .execute();
  await db.schema.createIndex("member_tags_phone_idx").on("member_tags").column("phone").execute();

  await db.schema.alterTable("wallet_ledger").addColumn("discount", "text").execute();
  await db.schema.alterTable("bookings").addColumn("discount_rule", "text").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("bookings").dropColumn("discount_rule").execute();
  await db.schema.alterTable("wallet_ledger").dropColumn("discount").execute();
  await db.schema.dropTable("member_tags").ifExists().execute();
  await db.schema.dropTable("discount_rules").ifExists().execute();
}
