
import { sql, type ColumnDefinitionBuilder, type Kysely } from "kysely";

/**
 * Standalone organiser mode: private, unlisted events.
 * listings gain visibility ('public' | 'private'), an optional share_token (unique) and invite_only (0/1).
 * area_id, venue_name, address, lat and lng become nullable, because a private event may have no fixed place.
 * hosts.type gains the value 'organiser'; it is a free varchar, so no DDL is needed.
 *
 * SQLite cannot drop NOT NULL in place. The Kysely migrator runs each migration inside a transaction, where
 * PRAGMA foreign_keys is a no-op, so DROP TABLE listings would cascade into listing_sessions and ticket_types.
 * Those two are copied aside, listings is rebuilt, and both children are restored from their stored DDL.
 *
 * down() refuses while any listing is private or has no location (it would have to delete real events to
 * restore NOT NULL), and removes the hidden categories and their templates when no listing uses them.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;
type ColumnBuilder = ColumnDefinitionBuilder;

const LISTING_COLUMNS = [
  "id", "host_id", "city_id", "area_id", "category_id", "subcategory_id", "template_id", "slug", "title", "summary",
  "description", "media", "venue_name", "address", "lat", "lng", "age_limit", "languages", "tags", "things_to_know",
  "external_url", "status", "featured_rank", "form_fields", "created_at", "review_note",
];

export async function up(db: Db) {
  // Categories gain a hidden flag: the private-event category must not appear in home rails or nav.
  await db.schema.alterTable("categories").addColumn("hidden", "integer", (c) => c.notNull().defaultTo(0)).execute();

  const engine = await detectEngine(db);
  if (engine === "sqlite") return rebuildSqlite(db, "private");
  return upPortable(db, engine === "postgres");
}

export async function down(db: Db) {
  const blocking = await sql<{ n: number }>`select count(*) as n from listings
    where visibility <> 'public' or area_id is null or venue_name is null or address is null or lat is null or lng is null`.execute(db);
  const n = Number(blocking.rows[0]?.n ?? 0);
  if (n > 0) throw new Error(`Can't roll back 0006_private_events: ${n} listing(s) are private or have no location. Delete them or give them a public location first.`);

  await removeHiddenReference(db);

  const engine = await detectEngine(db);
  if (engine === "sqlite") await rebuildSqlite(db, "original");
  else await downPortable(db, engine === "postgres");
  await db.schema.alterTable("categories").dropColumn("hidden").execute();
}

/** Postgres and MySQL both answer version(); SQLite has no such function. */
async function detectEngine(db: Db): Promise<"postgres" | "mysql" | "sqlite"> {
  // A failed statement does not abort a SQLite transaction, so the catch is a safe way to detect the engine.
  try {
    const r = await sql<{ v: string }>`select version() as v`.execute(db);
    return /postgres/i.test(String(r.rows[0]?.v ?? "")) ? "postgres" : "mysql";
  } catch {
    return "sqlite";
  }
}

/**
 * Hidden categories only exist for private events, and the code before 0006 would show them publicly.
 * Remove them, their subcategories and the templates that allow nothing but them, unless a listing uses one.
 */
async function removeHiddenReference(db: Db) {
  const all = await sql<{ id: string; slug: string; parentId: string | null; hidden: number }>`select id, slug, parent_id, hidden from categories`.execute(db);
  const hiddenIds = new Set(all.rows.filter((c) => Number(c.hidden)).map((c) => c.id));
  const cats = all.rows.filter((c) => hiddenIds.has(c.id) || (c.parentId !== null && hiddenIds.has(c.parentId)));
  if (!cats.length) return;
  const slugs = new Set(cats.map((c) => c.slug));
  const tpls = (await sql<{ id: string; allowedCategories: string }>`select id, allowed_categories from journey_templates`.execute(db)).rows
    .filter((t) => {
      const allowed: string[] = JSON.parse(t.allowedCategories || "[]");
      return allowed.length > 0 && allowed.every((a) => slugs.has(a));
    })
    .map((t) => t.id);
  const catIds = cats.map((c) => c.id);
  const used = await db
    .selectFrom("listings")
    .select("id")
    .where((eb) => eb.or([eb("category_id", "in", catIds), eb("subcategory_id", "in", catIds), ...(tpls.length ? [eb("template_id", "in", tpls)] : [])]))
    .limit(1)
    .executeTakeFirst();
  if (used) throw new Error(`Can't roll back 0006_private_events: listing ${used.id} uses a private-event category or template. Move it first.`);
  if (tpls.length) await db.deleteFrom("journey_templates").where("id", "in", tpls).execute();
  // Subcategories first, then their hidden parents.
  await db.deleteFrom("categories").where("id", "in", catIds).where("parent_id", "is not", null).execute();
  await db.deleteFrom("categories").where("id", "in", catIds).execute();
}

async function upPortable(db: Db, isPostgres: boolean) {
  for (const [col, type] of RELAXED) {
    await sql
      .raw(isPostgres ? `alter table listings alter column ${col} drop not null` : `alter table listings modify ${col} ${type} null`)
      .execute(db);
  }
  await db.schema.alterTable("listings").addColumn("visibility", txt, (c) => c.notNull().defaultTo("public")).execute();
  await db.schema.alterTable("listings").addColumn("share_token", txt).execute();
  await db.schema.createIndex("listings_share_token_uq").on("listings").column("share_token").unique().execute();
  await db.schema.alterTable("listings").addColumn("invite_only", "integer", (c) => c.notNull().defaultTo(0)).execute();
}

const RELAXED: [string, string][] = [
  ["area_id", txt],
  ["venue_name", txt],
  ["address", "text"],
  ["lat", "double precision"],
  ["lng", "double precision"],
];

async function downPortable(db: Db, isPostgres: boolean) {
  await sql.raw(isPostgres ? "drop index listings_share_token_uq" : "drop index listings_share_token_uq on listings").execute(db);
  for (const col of ["invite_only", "share_token", "visibility"]) await db.schema.alterTable("listings").dropColumn(col).execute();
  for (const [col, type] of RELAXED) {
    await sql
      .raw(isPostgres ? `alter table listings alter column ${col} set not null` : `alter table listings modify ${col} ${type} not null`)
      .execute(db);
  }
}

/** "private" is the shape after 0006 (nullable location, private-event columns); "original" is the 0005 shape. */
async function rebuildSqlite(db: Db, shape: "private" | "original") {
  const loc = shape === "original" ? (c: ColumnBuilder) => c.notNull() : (c: ColumnBuilder) => c;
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

  // Rebuild listings with the requested nullability and columns, then move it into place.
  let table = db.schema
    .createTable("listings_new")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("host_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("listings_host_id_fk", ["host_id"], "hosts", ["id"])
    .addColumn("city_id", txt, (c) => c.notNull())
    .addColumn("area_id", txt, loc)
    .addColumn("category_id", txt, (c) => c.notNull())
    .addColumn("subcategory_id", txt)
    .addColumn("template_id", txt, (c) => c.notNull())
    .addColumn("slug", txt, (c) => c.notNull())
    .addColumn("title", txt, (c) => c.notNull())
    .addColumn("summary", "text", (c) => c.notNull())
    .addColumn("description", "text", (c) => c.notNull())
    .addColumn("media", "text", (c) => c.notNull())
    .addColumn("venue_name", txt, loc)
    .addColumn("address", "text", loc)
    .addColumn("lat", "double precision", loc)
    .addColumn("lng", "double precision", loc)
    .addColumn("age_limit", txt, (c) => c.notNull())
    .addColumn("languages", "text", (c) => c.notNull())
    .addColumn("tags", "text", (c) => c.notNull())
    .addColumn("things_to_know", "text", (c) => c.notNull())
    .addColumn("external_url", "text")
    .addColumn("status", txt, (c) => c.notNull())
    .addColumn("featured_rank", "integer")
    .addColumn("form_fields", "text", (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("review_note", "text");
  if (shape === "private") {
    table = table
      .addColumn("visibility", txt, (c) => c.notNull().defaultTo("public"))
      .addColumn("share_token", txt, (c) => c.unique())
      .addColumn("invite_only", "integer", (c) => c.notNull().defaultTo(0));
  }
  await table.addUniqueConstraint("listings_city_slug_uq", ["city_id", "slug"]).execute();

  // Only the columns both shapes share are copied: new columns take their defaults, dropped ones are discarded.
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
