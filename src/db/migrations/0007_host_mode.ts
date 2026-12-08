
import type { Kysely } from "kysely";

/**
 * Host mode. 'marketplace' hosts list publicly after admin approval. 'standalone' hosts (self-serve organisers)
 * run private events only. Existing rows take the default 'marketplace', so current hosts and their gates stay unchanged.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema
    .alterTable("hosts")
    .addColumn("mode", "varchar(255)", (c) => c.notNull().defaultTo("marketplace"))
    .execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("hosts").dropColumn("mode").execute();
}
