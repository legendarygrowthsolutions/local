import type { Kysely } from "kysely";

/**
 * How each one-time code went out, so a late delivery failure can be matched back to it.
 * - `otp_codes.channel`: "sms" | "whatsapp". Null = written before this migration.
 * - `otp_codes.delivery_ref`: the provider's message id (WhatsApp `wamid…`). Null = the provider gave none.
 *   The WhatsApp status webhook looks codes up by it to fall back to SMS when a message fails.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema.alterTable("otp_codes").addColumn("channel", "varchar(255)").execute();
  await db.schema.alterTable("otp_codes").addColumn("delivery_ref", "varchar(255)").execute();
  await db.schema.createIndex("otp_codes_delivery_ref_idx").on("otp_codes").column("delivery_ref").execute();
}

export async function down(db: Db) {
  await db.schema.dropIndex("otp_codes_delivery_ref_idx").execute();
  await db.schema.alterTable("otp_codes").dropColumn("delivery_ref").execute();
  await db.schema.alterTable("otp_codes").dropColumn("channel").execute();
}
