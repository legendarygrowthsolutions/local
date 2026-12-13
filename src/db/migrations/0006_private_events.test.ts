
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, rootDb } from "@/db/client";
import { migrateToLatest, migrations } from "@/db/migrate";
import reference from "./0008_private_event_reference.json";

const MYSQL_ROOT = process.env.TEST_MYSQL_URL || "mysql://root:test@127.0.0.1:33061";
const kind = process.env.TEST_DB ?? "sqlite";
const dir = mkdtempSync(join(tmpdir(), "tonite-mig-"));
const mysqlDb = `tonite_mig_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
process.env.DATABASE_URL =
  kind === "postgres" ? "pglite:memory"
  : kind === "mysql" ? `${MYSQL_ROOT}/${mysqlDb}`
  : kind === "libsql" ? "libsql+file:" + join(dir, "mig.db")
  : "file:" + join(dir, "mig.db");
process.env.OTP_PROVIDER ??= "dev";

async function mysqlAdmin(statement: string) {
  const mysql = await import(/* @vite-ignore */ "mysql2/promise");
  const conn = await mysql.createConnection({ uri: MYSQL_ROOT });
  try {
    await conn.query(statement);
  } finally {
    await conn.end();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let conn: Kysely<any>;
let ran: string[] = [];

beforeAll(async () => {
  if (kind === "mysql") await mysqlAdmin(`create database \`${mysqlDb}\` character set utf8mb4`);
  conn = rootDb();
  const migrator = new Migrator({ db: conn, provider: { getMigrations: async () => migrations } });
  const { error } = await migrator.migrateTo("0005_operations");
  if (error) throw error;
  // Rows as 0005 left them: one host, one live listing with area and venue set, its session and its ticket.
  await sql`insert into hosts (id, type, brand_name, city_id, bio, kyc_status, status, since, contact_name, contact_phone, expected_per_month, submitted_at) values ('h_mig', 'host', 'Mig Host', 'c_nagpur', 'bio', 'verified', 'approved', '2026-01-01', 'Ana', '9000000001', '1-5', '2026-01-01')`.execute(conn);
  await sql`insert into listings (id, host_id, city_id, area_id, category_id, template_id, slug, title, summary, description, media, venue_name, address, lat, lng, age_limit, languages, tags, things_to_know, status, form_fields, created_at) values ('l_mig', 'h_mig', 'c_nagpur', 'ar_mig', 'cat_music', 'tpl_ticketed', 'mig-show', 'Mig Show', 's', 'd', '[]', 'Hall', 'Main Rd', 21.14, 79.08, 'all', '[]', '[]', '[]', 'live', '[]', '2026-01-01')`.execute(conn);
  await sql`insert into listing_sessions (id, listing_id, starts_at, ends_at, capacity, sold, label) values ('s_mig', 'l_mig', '2026-06-01T10:00:00Z', '2026-06-01T12:00:00Z', 50, 3, 'Evening')`.execute(conn);
  await sql`insert into ticket_types (id, listing_id, session_id, name, description, price, qty, sold, per_order_max, is_pass, sort) values ('tt_mig', 'l_mig', 's_mig', 'General', 'g', 50000, 50, 3, 4, 0, 0)`.execute(conn);
  ran = await migrateToLatest(conn);
}, 60_000);

afterAll(async () => {
  await closeDb();
  if (kind === "mysql") await mysqlAdmin(`drop database if exists \`${mysqlDb}\``);
  rmSync(dir, { recursive: true, force: true });
});

describe("0006_private_events on existing rows", () => {
  it("applies 0006 on top of 0005", () => {
    expect(ran).toContain("0006_private_events");
  });

  it("keeps the existing listing, session and ticket rows, with visibility public and invite_only 0", async () => {
    // The client's CamelCasePlugin maps result keys to camelCase, so read inviteOnly and areaId.
    const l = await sql<{ visibility: string; inviteOnly: number; areaId: string | null }>`select visibility, invite_only, area_id from listings where id = 'l_mig'`.execute(conn);
    expect(l.rows).toHaveLength(1);
    expect(l.rows[0].visibility).toBe("public");
    expect(Number(l.rows[0].inviteOnly)).toBe(0);
    expect(l.rows[0].areaId).toBe("ar_mig");
    const s = await sql<{ n: number }>`select count(*) as n from listing_sessions where id = 's_mig' and listing_id = 'l_mig' and sold = 3`.execute(conn);
    expect(Number(s.rows[0].n)).toBe(1);
    const t = await sql<{ n: number }>`select count(*) as n from ticket_types where id = 'tt_mig' and listing_id = 'l_mig' and session_id = 's_mig' and sold = 3`.execute(conn);
    expect(Number(t.rows[0].n)).toBe(1);
  });

  it("keeps the foreign keys: no child row is orphaned by the listings rebuild", async () => {
    const tOrphans = await sql<{ n: number }>`select count(*) as n from ticket_types t where not exists (select 1 from listings l where l.id = t.listing_id)`.execute(conn);
    expect(Number(tOrphans.rows[0].n)).toBe(0);
    const sOrphans = await sql<{ n: number }>`select count(*) as n from listing_sessions s where not exists (select 1 from listings l where l.id = s.listing_id)`.execute(conn);
    expect(Number(sOrphans.rows[0].n)).toBe(0);
  });

  it("accepts a private event with no area, venue or coordinates", async () => {
    await sql`insert into listings (id, host_id, city_id, area_id, category_id, template_id, slug, title, summary, description, media, venue_name, address, lat, lng, age_limit, languages, tags, things_to_know, status, form_fields, created_at, visibility, share_token) values ('l_priv', 'h_mig', 'c_nagpur', null, 'cat_private-event', 'tpl_private_free', 'priv-party', 'Private Party', 's', 'd', '[]', null, null, null, null, 'all', '[]', '[]', '[]', 'live', '[]', '2026-01-01', 'private', 'tok_private_mig1')`.execute(conn);
    const r = await sql<{ areaId: string | null; visibility: string }>`select area_id, visibility from listings where id = 'l_priv'`.execute(conn);
    expect(r.rows[0].areaId).toBeNull();
    expect(r.rows[0].visibility).toBe("private");
  });
});

describe("0006_private_events rollback", () => {
  const migrator = () => new Migrator({ db: conn, provider: { getMigrations: async () => migrations } });
  const count = async (q: string) => Number((await sql<{ n: number }>`${sql.raw(q)}`.execute(conn)).rows[0].n);

  beforeAll(async () => {
    // The private-event category and template, as 0008 or the reference seed would add them.
    await conn.insertInto("categories").values(reference.categories).execute();
    await conn.insertInto("journeyTemplates").values(reference.journeyTemplates).execute();
    // Step back past 0008 and 0007 first, so each attempt below only runs 0006's down().
    const { error } = await migrator().migrateTo("0006_private_events");
    if (error) throw error;
  });

  it("refuses while a private listing exists, and changes nothing", async () => {
    const { error } = await migrator().migrateTo("0005_operations");
    expect(String(error)).toMatch(/1 listing\(s\) are private or have no location/);
    expect(await count("select count(*) as n from listings where visibility = 'private'")).toBe(1);
  });

  it("refuses while a listing uses the private-event category", async () => {
    await sql`delete from listings where id = 'l_priv'`.execute(conn);
    await sql`insert into listings (id, host_id, city_id, area_id, category_id, template_id, slug, title, summary, description, media, venue_name, address, lat, lng, age_limit, languages, tags, things_to_know, status, form_fields, created_at) values ('l_cat', 'h_mig', 'c_nagpur', 'ar_mig', 'cat_private-event', 'tpl_ticketed', 'cat-show', 'Cat Show', 's', 'd', '[]', 'Hall', 'Main Rd', 21.14, 79.08, 'all', '[]', '[]', '[]', 'live', '[]', '2026-01-01')`.execute(conn);
    const { error } = await migrator().migrateTo("0005_operations");
    expect(String(error)).toMatch(/l_cat uses a private-event category/);
    await sql`delete from listings where id = 'l_cat'`.execute(conn);
  });

  it("restores the 0005 shape and keeps existing rows", async () => {
    const { error } = await migrator().migrateTo("0005_operations");
    if (error) throw error;
    await expect(sql`select visibility from listings`.execute(conn)).rejects.toThrow();
    await expect(sql`select hidden from categories`.execute(conn)).rejects.toThrow();
    await expect(
      sql`insert into listings (id, host_id, city_id, area_id, category_id, template_id, slug, title, summary, description, media, venue_name, address, lat, lng, age_limit, languages, tags, things_to_know, status, form_fields, created_at) values ('l_null', 'h_mig', 'c_nagpur', null, 'cat_music', 'tpl_ticketed', 'null-area', 'T', 's', 'd', '[]', 'Hall', 'Main Rd', 21.14, 79.08, 'all', '[]', '[]', '[]', 'live', '[]', '2026-01-01')`.execute(conn),
    ).rejects.toThrow();
    expect(await count("select count(*) as n from listings where id = 'l_mig' and area_id = 'ar_mig'")).toBe(1);
    expect(await count("select count(*) as n from listing_sessions where id = 's_mig' and listing_id = 'l_mig' and sold = 3")).toBe(1);
    expect(await count("select count(*) as n from ticket_types where id = 'tt_mig' and listing_id = 'l_mig' and sold = 3")).toBe(1);
    expect(await count("select count(*) as n from categories where id = 'cat_private-event'")).toBe(0);
    expect(await count("select count(*) as n from journey_templates where id like 'tpl_private_%'")).toBe(0);
  });

  it("migrates forward again", async () => {
    const again = await migrateToLatest(conn);
    expect(again).toContain("0006_private_events");
    expect(await count("select count(*) as n from listings where id = 'l_mig' and visibility = 'public'")).toBe(1);
  });
});
