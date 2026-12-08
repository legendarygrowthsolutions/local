
import { describe, expect, it } from "vitest";
import { repo } from "@/repositories";
import { setupTestDb } from "@/test/db";
import { makeListing } from "@/test/fixtures";
import { newShareToken } from "@/lib/share-token";
import { getListingDetailById } from "./discover";
import { ServiceError } from "./errors";

setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code };
    throw e;
  }
  return null;
}

async function privateListing(patch: { status?: "live" | "ended" } = {}) {
  const token = newShareToken();
  const made = await makeListing({
    listing: { visibility: "private", status: patch.status ?? "live", shareToken: token, inviteOnly: false },
  });
  return { ...made, token };
}

describe("getListingDetailById private gate (signoff 11d)", () => {
  it("an ended private listing with a valid token gives 404", async () => {
    const { listing, token } = await privateListing({ status: "ended" });
    expect(await err(getListingDetailById(listing.id, { token }))).toMatchObject({ status: 404 });
  });

  it("a private listing whose host is rejected, with a valid token, gives 404", async () => {
    const { listing, token } = await privateListing();
    const host = (await repo.hosts.byId(listing.hostId))!;
    const originalStatus = host.status;
    try {
      await repo.hosts.update(host.id, { status: "rejected" });
      expect(await err(getListingDetailById(listing.id, { token }))).toMatchObject({ status: 404 });
    } finally {
      await repo.hosts.update(host.id, { status: originalStatus });
    }
  });

  it("a live private listing with a valid token resolves", async () => {
    const { listing, token } = await privateListing();
    const d = await getListingDetailById(listing.id, { token });
    expect(d.listing.id).toBe(listing.id);
  });
});
