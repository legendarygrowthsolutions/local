
import { describe, expect, it } from "vitest";
import type { User } from "@/contracts";
import { makeUser, setupTestDb } from "@/test/db";
import { getCategoryTree } from "@/services/catalog";
import { resolveHostContext } from "@/services/host";
import { startOrganiser } from "@/services/organiser";
import { wizardProps } from "./catalog";

setupTestDb();

async function organiserCtx() {
  const user: User = await makeUser({ name: "Wizard Catalog" });
  const host = await startOrganiser(user.id, { brandName: "Wizard Catalog" });
  return (await resolveHostContext(user, host.id))!;
}

describe("wizard catalog keeps hidden categories for lookup, not as choices", () => {
  it("wizardProps includes cat_private-event named 'Private event'", async () => {
    const { catalog } = await wizardProps(await organiserCtx());
    const cat = catalog.categories.find((c) => c.id === "cat_private-event");
    expect(cat?.name).toBe("Private event");
  });

  it("getCategoryTree still excludes the hidden private-event category", async () => {
    const tree = await getCategoryTree();
    expect(tree.some((c) => c.id === "cat_private-event")).toBe(false);
  });
});
