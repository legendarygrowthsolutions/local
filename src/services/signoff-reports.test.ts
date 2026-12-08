
import { describe, expect, it } from "vitest";
import type { User } from "@/contracts";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "./errors";
import { applyAsHost, resolveHostContext } from "./host";
import { requestPublicUpgrade, startOrganiser } from "./organiser";
import { hostReport, hostReportCsv } from "./reports";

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

const PDF = "data:application/pdf;base64," + Buffer.from("%PDF-1.4 signoff").toString("base64");

describe("reports for standalone organisers", () => {
  it("a standalone organiser waiting on a public upgrade gets both reports", async () => {
    const user: User = await makeUser({ name: "Organiser" });
    const host = await startOrganiser(user.id, { brandName: "Report Organiser" });
    await requestPublicUpgrade(host.id);
    const ctx = (await resolveHostContext(user, host.id))!;
    expect(ctx.host.status).toBe("pending");
    await expect(hostReport(ctx, "30d")).resolves.toBeDefined();
    await expect(hostReportCsv(ctx, "30d")).resolves.toBeDefined();
  });

  it("a pending marketplace host still gets 403 not_approved on both reports", async () => {
    const user: User = await makeUser({ name: "Marketplace Applicant" });
    const app = {
      type: "community" as const, brandName: "Fresh Host", cityId: "c_pune", contactName: "C", email: "", instagram: "", website: "", bio: "We host things for people in Pune.",
      expectedPerMonth: "1–2" as const, wantsPaid: true, gstin: "27abcde1234f1z5",
      documents: [{ kind: "pan" as const, fileName: "pan.pdf", data: PDF }, { kind: "bank" as const, fileName: "b.pdf", data: PDF }],
    };
    const h = (await applyAsHost(user, app))!;
    const ctx = (await resolveHostContext(user, h.id))!;
    expect(ctx.host).toMatchObject({ status: "pending", mode: "marketplace" });
    expect(await err(hostReport(ctx, "30d"))).toMatchObject({ status: 403, code: "not_approved" });
    expect(await err(hostReportCsv(ctx, "30d"))).toMatchObject({ status: 403, code: "not_approved" });
  });
});
