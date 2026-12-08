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
  it("are restored by seedReference on a database that already has cities", async () => {
    const db = rootDb();
    await db.deleteFrom("journeyTemplates").where("id", "in", [PRIVATE_FREE_TEMPLATE, PRIVATE_PAID_TEMPLATE]).execute();
    expect((await templateIds()).has(PRIVATE_FREE_TEMPLATE)).toBe(false);

    await seedReference(db);

    const ids = await templateIds();
    expect(ids.has(PRIVATE_FREE_TEMPLATE)).toBe(true);
    expect(ids.has(PRIVATE_PAID_TEMPLATE)).toBe(true);
  });
});
