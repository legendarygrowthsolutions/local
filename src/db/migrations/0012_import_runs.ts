import { MysqlAdapter, sql, type Kysely } from "kysely";

/**
 * Import runs: one fetch of a source (today only `khelomore`) for one city, run in the background from
 * Superadmin → Imports, reviewed as a diff against the database and applied row by row.
 * See `src/services/importers/runs.ts` for the lifecycle (queued → running → done | failed).
 *
 * `snapshot` holds the fetched raw data (gzip + base64 JSON, about 55 KB for Nagpur's 58 venues), kept so the review and
 * apply always work from exactly what was fetched. Same portability rules as 0001 (ISO text times, JSON
 * in text, varchar(255) keys, MEDIUMTEXT on MySQL for payloads over 64 KB).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;
const bigText = (db: Db) => (db.getExecutor().adapter instanceof MysqlAdapter ? sql`mediumtext` : sql`text`);

export async function up(db: Db) {
  await db.schema
    .createTable("import_runs")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("source", txt, (c) => c.notNull()) // khelomore
    .addColumn("city_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("import_runs_city_id_fk", ["city_id"], "cities", ["id"])
    .addColumn("status", txt, (c) => c.notNull()) // queued | running | done | failed
    .addColumn("started_by", txt) // admin user id (no FK: runs outlive accounts)
    .addColumn("started_at", txt, (c) => c.notNull())
    .addColumn("finished_at", txt)
    .addColumn("progress", "text") // JSON { step, done, total }
    .addColumn("error", "text")
    .addColumn("snapshot", bigText(db)) // gzip+base64 JSON KmSnapshot; null until the fetch finishes
    .addColumn("summary", bigText(db)) // JSON: fetch counts, then every apply
    .execute();
  await db.schema.createIndex("import_runs_source_city_idx").on("import_runs").columns(["source", "city_id", "status"]).execute();
  await db.schema.createIndex("import_runs_started_idx").on("import_runs").column("started_at").execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("import_runs").ifExists().execute();
}
