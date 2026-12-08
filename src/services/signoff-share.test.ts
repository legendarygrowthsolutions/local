
import { describe, expect, it } from "vitest";
import type { User } from "@/contracts";
import { repo } from "@/repositories";
import { addDays, todayIST } from "@/lib/time";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "./errors";
import { inviteMember, resolveHostContext, saveListing, setMemberScope } from "./host";
import { regenerateShareToken, startOrganiser } from "./organiser";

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

const privateInput = (title: string) => ({
  kind: "event" as const,
  visibility: "private" as const,
  title,
  categoryId: "cat_private-event",
  templateId: "tpl_private_free",
  subcategoryId: null,
  summary: "A private gathering for friends",
  description: "A private gathering with enough description for the listing wizard to accept it without complaint.",
  ageLimit: "all" as const,
  languages: ["English"],
  areaId: null,
  venueName: null,
  address: "12 Hill Road, Sitabuldi, Nagpur",
  media: [],
  sessions: [{ date: addDays(todayIST(), 6), startMins: 1200, endMins: 1320, capacity: 0, label: "" }],
  tickets: [{ name: "Entry", description: "", price: 0, qty: 40, perOrderMax: 4, isPass: false, sessionIndex: null }],
  thingsToKnow: ["Doors at 7:30"],
  formFields: [],
  externalUrl: null,
});

async function organiserCtx(brandName = "Share Organiser") {
  const user: User = await makeUser({ name: "Organiser" });
  const host = await startOrganiser(user.id, { brandName });
  const ctx = (await resolveHostContext(user, host.id))!;
  return { user, host, ctx };
}

describe("regenerateShareToken signoff", () => {
  it("refuses a public listing", async () => {
    const { ctx } = await organiserCtx();
    const saved = await saveListing(ctx, privateInput("Public one") as never, true);
    const publicListing = await repo.listings.update(saved.id, { visibility: "public" });
    expect(publicListing?.visibility).toBe("public");
    expect(await err(regenerateShareToken(ctx, saved.id))).toMatchObject({ status: 400 });
  });

  it("refuses a manager outside the listing scope", async () => {
    const { ctx } = await organiserCtx();
    const saved = await saveListing(ctx, privateInput("Owner's party") as never, true);
    await makeUser({ phone: "9123456789", name: "Manager" });
    const manager = await inviteMember(ctx, "9123456789", "Manager", []);
    const managerUser = (await repo.users.byPhone("9123456789"))!;
    const managerCtx = (await resolveHostContext(managerUser, ctx.host.id))!;
    expect(manager.role).toBe("manager");
    await setMemberScope(ctx, manager.id, []);
    expect(await err(regenerateShareToken(managerCtx, saved.id))).toMatchObject({ status: 404 });
  });

  it("gives the owner a new 22+ character token", async () => {
    const { ctx } = await organiserCtx();
    const saved = await saveListing(ctx, privateInput("Rotate for owner") as never, true);
    const before = (await repo.listings.byId(saved.id))!.shareToken;
    const next = await regenerateShareToken(ctx, saved.id);
    expect(next).not.toBe(before);
    expect(next.length).toBeGreaterThanOrEqual(22);
  });
});
