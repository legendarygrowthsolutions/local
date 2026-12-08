import { describe, expect, it } from "vitest";
import { rootDb } from "@/db/client";
import { seedReference } from "@/db/seed/reference";
import { setupTestDb } from "@/test/db";
import { PRIVATE_FREE_TEMPLATE, PRIVATE_PAID_TEMPLATE } from "./private";

setupTestDb();

async function templateIds(): Promise<Set<string>> {
  const rows = await rootDb().selectFrom("journeyTemplates").select("id").execute();
  return new Set(rows.map((r) => r.id));
}

describe("private event templates", () => {
  // Existing databases get them once from migration 0008; seedReference must not restore what an admin deletes.
  it("are loaded into a seeded database", async () => {
    const ids = await templateIds();
    expect(ids.has(PRIVATE_FREE_TEMPLATE)).toBe(true);
    expect(ids.has(PRIVATE_PAID_TEMPLATE)).toBe(true);
  });

  it("are not brought back by seedReference after an admin deletes them", async () => {
    const db = rootDb();
    await db.deleteFrom("journeyTemplates").where("id", "in", [PRIVATE_FREE_TEMPLATE, PRIVATE_PAID_TEMPLATE]).execute();
    expect(await seedReference(db)).toBe(0);
    const ids = await templateIds();
    expect(ids.has(PRIVATE_FREE_TEMPLATE)).toBe(false);
    expect(ids.has(PRIVATE_PAID_TEMPLATE)).toBe(false);
  });
});
