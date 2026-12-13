
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeDb, rootDb } from "@/db/client";
import { migrateToLatest, migrations } from "@/db/migrate";

const dir = mkdtempSync(join(tmpdir(), "tonite-mode-"));
process.env.DATABASE_URL ??= "file:" + join(dir, "mode.db");
process.env.OTP_PROVIDER ??= "dev";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: Kysely<any>;

beforeAll(async () => {
  db = rootDb();
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error } = await migrator.migrateTo("0006_private_events");
  if (error) throw error;
  await sql`insert into hosts (id, type, brand_name, city_id, bio, kyc_status, status, since, contact_name, contact_phone, expected_per_month, wants_paid, submitted_at)
    values ('h_pre_0007', 'venue', 'Pre Mode', 'c_nagpur', '', 'none', 'approved', '2026-01-01', 'C', '0000', '1-2', 0, '2026-01-01T00:00:00.000Z')`.execute(db);
  await migrateToLatest(db);
});

afterAll(async () => {
  await closeDb();
});

describe("migration 0007 host mode", () => {
  it("defaults existing hosts to marketplace", async () => {
    const r = await sql<{ mode: string }>`select mode from hosts where id = 'h_pre_0007'`.execute(db);
    expect(r.rows[0]?.mode).toBe("marketplace");
  });
});
