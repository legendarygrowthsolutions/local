import type { Kysely } from "kysely";
import rows from "./0008_private_event_reference.json";

/**
 * Private-event reference rows (the hidden category and its two journey templates) for databases that were
 * set up before they existed. A fresh database has no cities yet and gets them from seedReference with the
 * rest of the reference data, so this does nothing there.
 *
 * It runs once, like every migration, so a row a superadmin deletes later stays deleted: seedReference
 * only ever loads a fresh database. The rows are a frozen snapshot of the mapped reference data at the time
 * of this migration (column names are camelCase; the CamelCasePlugin maps them), so later schema changes
 * can't break it.
 *
 * down() deliberately leaves the rows: listings may use them, and they are valid under 0007. Rolling back past
 * 0006 removes them (0006's down() handles hidden categories). It must still exist: Kysely skips a migration
 * with no down() but keeps it recorded, and the next migrate then fails with "corrupted migrations".
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  if (!(await db.selectFrom("cities").select("id").limit(1).executeTakeFirst())) return;
  for (const table of ["categories", "journeyTemplates"] as const) {
    const wanted: { id: string }[] = rows[table];
    const have = new Set((await db.selectFrom(table).select("id").where("id", "in", wanted.map((r) => r.id)).execute()).map((r) => r.id as string));
    const missing = wanted.filter((r) => !have.has(r.id));
    if (missing.length) await db.insertInto(table).values(missing).execute();
  }
}

export async function down() {}
