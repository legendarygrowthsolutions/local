
import { sql, type Kysely } from "kysely";

/**
 * Standalone organiser mode: private, unlisted events.
 * listings gain visibility ('public' | 'private'), an optional share_token (unique) and invite_only (0/1).
 * area_id, venue_name, address, lat and lng become nullable, because a private event may have no fixed place.
 * hosts.type gains the value 'organiser'; it is a free varchar, so no DDL is needed.
 *
 * SQLite cannot drop NOT NULL in place. The Kysely migrator runs each migration inside a transaction, where
 * PRAGMA foreign_keys is a no-op, so DROP TABLE listings would cascade into listing_sessions and ticket_types.
 * Those two are copied aside, listings is rebuilt, and both children are restored from their stored DDL.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

const LISTING_COLUMNS = [
  "id", "host_id", "city_id", "area_id", "category_id", "subcategory_id", "template_id", "slug", "title", "summary",
  "description", "media", "venue_name", "address", "lat", "lng", "age_limit", "languages", "tags", "things_to_know",
  "external_url", "status", "featured_rank", "form_fields", "created_at", "review_note",
];

export async function up(db: Db) {
  // Categories gain a hidden flag: the private-event category must not appear in home rails or nav.
  await db.schema.alterTable("categories").addColumn("hidden", "integer", (c) => c.notNull().defaultTo(0)).execute();

  // Postgres and MySQL both answer version(); SQLite has no such function. A failed statement does not abort
  // a SQLite transaction, so the catch is a safe way to detect the engine.
  let engine: "postgres" | "mysql" | "sqlite" = "sqlite";
  try {
    const r = await sql<{ v: string }>`select version() as v`.execute(db);
    engine = /postgres/i.test(String(r.rows[0]?.v ?? "")) ? "postgres" : "mysql";
  } catch {
    engine = "sqlite";
  }
  if (engine === "sqlite") return rebuildSqlite(db);
  return upPortable(db, engine === "postgres");
}

async function upPortable(db: Db, isPostgres: boolean) {
  const nullable: [string, string][] = [
    ["area_id", txt],
    ["venue_name", txt],
    ["address", "text"],
    ["lat", "double precision"],
    ["lng", "double precision"],
  ];
  for (const [col, type] of nullable) {
    await sql
      .raw(isPostgres ? `alter table listings alter column ${col} drop not null` : `alter table listings modify ${col} ${type} null`)
      .execute(db);
  }
  await db.schema.alterTable("listings").addColumn("visibility", txt, (c) => c.notNull().defaultTo("public")).execute();
  await db.schema.alterTable("listings").addColumn("share_token", txt).execute();
  await db.schema.createIndex("listings_share_token_uq").on("listings").column("share_token").unique().execute();
  await db.schema.alterTable("listings").addColumn("invite_only", "integer", (c) => c.notNull().defaultTo(0)).execute();
}

async function rebuildSqlite(db: Db) {
  // Capture each child's stored DDL (table and indexes) so it is restored exactly, including later changes.
  const children = ["listing_sessions", "ticket_types"];
  const saved: { table: string; ddl: string; indexes: string[] }[] = [];
  for (const name of children) {
    const t = await sql<{ sql: string }>`select sql from sqlite_master where type = 'table' and name = ${name}`.execute(db);
    const i = await sql<{ sql: string }>`select sql from sqlite_master where type = 'index' and tbl_name = ${name} and sql is not null`.execute(db);
    saved.push({ table: name, ddl: t.rows[0].sql, indexes: i.rows.map((r) => r.sql) });
  }

  // Copy the children aside, then drop them so the listings drop cannot cascade.
  for (const s of saved) {
    await sql.raw(`create table ${s.table}_keep as select * from ${s.table}`).execute(db);
    await sql.raw(`drop table ${s.table}`).execute(db);
  }

  // Rebuild listings with the new nullability and columns, then move it into place.
  await db.schema
    .createTable("listings_new")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("host_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("listings_host_id_fk", ["host_id"], "hosts", ["id"])
    .addColumn("city_id", txt, (c) => c.notNull())
    .addColumn("area_id", txt)
    .addColumn("category_id", txt, (c) => c.notNull())
    .addColumn("subcategory_id", txt)
    .addColumn("template_id", txt, (c) => c.notNull())
    .addColumn("slug", txt, (c) => c.notNull())
    .addColumn("title", txt, (c) => c.notNull())
    .addColumn("summary", "text", (c) => c.notNull())
    .addColumn("description", "text", (c) => c.notNull())
    .addColumn("media", "text", (c) => c.notNull())
    .addColumn("venue_name", txt)
    .addColumn("address", "text")
    .addColumn("lat", "double precision")
    .addColumn("lng", "double precision")
    .addColumn("age_limit", txt, (c) => c.notNull())
    .addColumn("languages", "text", (c) => c.notNull())
    .addColumn("tags", "text", (c) => c.notNull())
    .addColumn("things_to_know", "text", (c) => c.notNull())
    .addColumn("external_url", "text")
    .addColumn("status", txt, (c) => c.notNull())
    .addColumn("featured_rank", "integer")
    .addColumn("form_fields", "text", (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("review_note", "text")
    .addColumn("visibility", txt, (c) => c.notNull().defaultTo("public"))
    .addColumn("share_token", txt, (c) => c.unique())
    .addColumn("invite_only", "integer", (c) => c.notNull().defaultTo(0))
    .addUniqueConstraint("listings_city_slug_uq", ["city_id", "slug"])
    .execute();

  const cols = LISTING_COLUMNS.join(", ");
  await sql.raw(`insert into listings_new (${cols}) select ${cols} from listings`).execute(db);
  await db.schema.dropTable("listings").execute();
  await sql.raw(`alter table listings_new rename to listings`).execute(db);
  await db.schema.createIndex("listings_city_status_idx").on("listings").columns(["city_id", "status"]).execute();
  await db.schema.createIndex("listings_host_idx").on("listings").column("host_id").execute();

  // Restore the children from their stored DDL, refill them, and remove the copies.
  for (const s of saved) {
    await sql.raw(s.ddl).execute(db);
    for (const idx of s.indexes) await sql.raw(idx).execute(db);
    await sql.raw(`insert into ${s.table} select * from ${s.table}_keep`).execute(db);
    await sql.raw(`drop table ${s.table}_keep`).execute(db);
  }
}
