
import { describe, expect, it } from "vitest";
import { makeUser, setupTestDb } from "@/test/db";
import { allIndexablePaths, getHostProfile } from "./discover";
import { ServiceError } from "./errors";
import { startOrganiser } from "./organiser";

setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

describe("standalone hosts have no /h/ page", () => {
  it("the host page is 404 for a standalone host, even when approved", async () => {
    const user = await makeUser();
    const host = await startOrganiser(user.id, { brandName: "Hostpage Standalone Crew" });
    expect(host.mode).toBe("standalone");
    expect(host.status).toBe("approved");
    expect(await err(getHostProfile(host.slug))).toMatchObject({ status: 404 });
  });

  it("the sitemap has no /h/ entry for a standalone host", async () => {
    const user = await makeUser();
    const host = await startOrganiser(user.id, { brandName: "Hostpage Sitemap Crew" });
    const paths = await allIndexablePaths();
    expect(paths.some((p) => p.path === `/h/${host.slug}`)).toBe(false);
  });
});

describe("marketplace hosts keep their /h/ page", () => {
  it("a marketplace host still renders its profile", async () => {
    const p = await getHostProfile("tidewater-collective");
    expect(p.host.mode).toBe("marketplace");
    expect(p.host.id).toBe("h_mumbai_1");
  });

  it("the sitemap still lists a marketplace host's /h/ entry", async () => {
    const paths = await allIndexablePaths();
    expect(paths.some((p) => p.path === "/h/tidewater-collective")).toBe(true);
  });
});
