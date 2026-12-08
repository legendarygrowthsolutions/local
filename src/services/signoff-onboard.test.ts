import { describe, expect, it } from "vitest";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "./errors";
import { memberships } from "./host";
import { startOrganiser } from "./organiser";

setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  throw new Error("expected a ServiceError");
}

describe("startOrganiser onboarding failures", () => {
  it("refuses an empty brand with 400 and creates no host", async () => {
    const user = await makeUser({ name: "Empty Brand" });
    const e = await err(startOrganiser(user.id, { brandName: "" }));
    expect(e).toMatchObject({ status: 400 });
    expect(await memberships(user.id)).toHaveLength(0);
  });

  it("a second startOrganiser for the same user returns the existing host and creates no second row", async () => {
    const user = await makeUser({ name: "Repeat Onboard" });
    const first = await startOrganiser(user.id, { brandName: "First Brand" });
    const second = await startOrganiser(user.id, { brandName: "Second Brand" });
    expect(second.id).toBe(first.id);
    expect(await memberships(user.id)).toHaveLength(1);
  });
});
