import type { Kysely } from "kysely";

/**
 * A host's own Razorpay account. When one is connected and enabled, guests pay into it directly
 * instead of the platform's account.
 * - `host_gateway_accounts`: one row per host. The key secret and webhook secret are stored
 *   encrypted (see src/lib/secret-box.ts). `webhook_token` is the unguessable part of that host's
 *   webhook URL. Disconnecting sets `enabled` to 0 and keeps the keys, so payments already taken
 *   through the account can still be refunded.
 * - `payments.gateway_host_id`: the host whose account took the payment. NULL = the platform's account.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema
    .createTable("host_gateway_accounts")
    .addColumn("host_id", "varchar(255)", (c) => c.primaryKey())
    .addColumn("provider", "varchar(255)", (c) => c.notNull())
    .addColumn("key_id", "varchar(255)", (c) => c.notNull())
    .addColumn("key_secret_enc", "text", (c) => c.notNull())
    .addColumn("webhook_secret_enc", "text", (c) => c.notNull())
    .addColumn("webhook_token", "varchar(255)", (c) => c.notNull())
    .addColumn("enabled", "integer", (c) => c.notNull().defaultTo(1))
    .addColumn("created_at", "varchar(255)", (c) => c.notNull())
    .addColumn("updated_at", "varchar(255)", (c) => c.notNull())
    .addColumn("updated_by", "varchar(255)")
    .addForeignKeyConstraint("host_gateway_accounts_host_fk", ["host_id"], "hosts", ["id"], (fk) => fk.onDelete("cascade"))
    .execute();
  await db.schema.createIndex("host_gateway_accounts_token_idx").on("host_gateway_accounts").column("webhook_token").unique().execute();
  await db.schema.alterTable("payments").addColumn("gateway_host_id", "varchar(255)").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("payments").dropColumn("gateway_host_id").execute();
  await db.schema.dropTable("host_gateway_accounts").execute();
}
