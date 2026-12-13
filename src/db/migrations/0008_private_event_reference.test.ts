import { afterAll, describe, expect, it } from "vitest";
import { Migrator } from "kysely/migration";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@/db/client";
import { migrateToLatest, migrations } from "@/db/migrate";
import { seedReference } from "@/db/seed/reference";

const CAT = "cat_private-event";
const TPLS = ["tpl_private_free", "tpl_private_ticketed"];

const dir = mkdtempSync(join(tmpdir(), "tonite-0008-"));
const existing = createDb("file:" + join(dir, "existing.db"));
const fresh = createDb("file:" + join(dir, "fresh.db"));
afterAll(async () => {
  await existing.destroy();
  await fresh.destroy();
  rmSync(dir, { recursive: true, force: true });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function privateIds(db: any) {
  const cats = await db.selectFrom("categories").select(["id", "hidden"]).where("id", "=", CAT).execute();
  const tpls = await db.selectFrom("journeyTemplates").select(["id", "steps", "rules"]).where("id", "in", TPLS).execute();
  return { cats, tpls };
}

describe("migration 0008 private-event reference rows", () => {
  it("adds the hidden category and both templates to a database set up before them", async () => {
    // An install from before private events: reference data loaded, but none of the private rows.
    const { error } = await new Migrator({ db: existing, provider: { getMigrations: async () => migrations } }).migrateTo("0007_host_mode");
    if (error) throw error;
    await seedReference(existing);
    await existing.deleteFrom("journeyTemplates").where("id", "in", TPLS).execute();
    await existing.deleteFrom("categories").where("id", "=", CAT).execute();

    await migrateToLatest(existing);
    const { cats, tpls } = await privateIds(existing);
    expect(cats).toEqual([{ id: CAT, hidden: 1 }]);
    expect(tpls.map((t: { id: string }) => t.id).sort()).toEqual([...TPLS].sort());
    for (const t of tpls) {
      expect(Array.isArray(JSON.parse(t.steps))).toBe(true);
      expect(typeof JSON.parse(t.rules)).toBe("object");
    }
  });

  it("runs once: rows an admin deletes afterwards stay deleted across restarts", async () => {
    await existing.deleteFrom("journeyTemplates").where("id", "in", TPLS).execute();
    await existing.deleteFrom("categories").where("id", "=", CAT).execute();
    // What every server start does.
    expect(await migrateToLatest(existing)).toEqual([]);
    expect(await seedReference(existing)).toBe(0);
    expect(await privateIds(existing)).toEqual({ cats: [], tpls: [] });
  });

  it("does nothing on a fresh database; seedReference loads the private rows there", async () => {
    await migrateToLatest(fresh);
    expect(await privateIds(fresh)).toEqual({ cats: [], tpls: [] });
    await seedReference(fresh);
    const { cats, tpls } = await privateIds(fresh);
    expect(cats).toHaveLength(1);
    expect(tpls).toHaveLength(2);
  });
});
