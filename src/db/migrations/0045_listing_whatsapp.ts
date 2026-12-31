import type { Kysely } from "kysely";

/**
 * Events whose guests get their booking confirmation on WhatsApp (Superadmin → Listing moderation → "WhatsApp
 * confirmation"). A row = on; no row = off. Every message is paid for by the platform, so it is off unless switched on.
 * Kite Carnival 2.0 is the first event to have it, where that listing exists.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;
const FIRST = "l_kite_carnival_2027";

export async function up(db: Db) {
  await db.schema
    .createTable("listing_whatsapp")
    .addColumn("listing_id", txt, (c) => c.primaryKey())
    .addColumn("created_by", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  const kite = await db.selectFrom("listings").select("id").where("id", "=", FIRST).executeTakeFirst();
  if (kite) await db.insertInto("listing_whatsapp").values({ listing_id: FIRST, created_by: "migration", created_at: new Date().toISOString() }).execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("listing_whatsapp").ifExists().execute();
}
