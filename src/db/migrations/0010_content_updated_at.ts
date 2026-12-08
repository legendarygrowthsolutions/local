import type { Kysely } from "kysely";

/**
 * When a listing, venue or host (brand) page's content last changed, for the sitemap's lastmod.
 * Nullable: rows from before this migration fall back to their created/submitted time.
 * Set by the repository on insert, on update, and (for listings) when sessions or tickets change.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  for (const t of ["listings", "venues", "hosts"]) await db.schema.alterTable(t).addColumn("updated_at", txt).execute();
}

export async function down(db: Db) {
  for (const t of ["listings", "venues", "hosts"]) await db.schema.alterTable(t).dropColumn("updated_at").execute();
}
