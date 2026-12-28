import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/services/events-sync", () => ({
  syncEvents: vi.fn(async (_db: unknown, opts: { from: string; to: string; prune: boolean | "confirmed" }) => ({
    dry: false, from: opts.from, to: opts.to, inRange: 2, duplicates: [], added: [{ title: "New gig" }], updated: [], removed: [], notes: ["a note"], multi: [], ms: 12,
    sources: [{ source: "district", status: "ok", events: 2, note: "" }, { source: "bookmyshow", status: "skipped", events: 0, note: "" }],
  })),
}));
vi.mock("@/db/client", async (orig) => ({ ...(await orig<object>()), rootDb: () => ({}) }));

const { POST } = await import("./route");
const { syncEvents } = await import("@/services/events-sync");
const call = (auth?: string) =>
  POST(new NextRequest("http://127.0.0.1:8160/api/cron/events-sync", { method: "POST", headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({}) } as never);

afterEach(() => {
  delete process.env.CRON_SECRET;
  vi.mocked(syncEvents).mockClear();
});

describe("nightly event sync endpoint", () => {
  it("is off without a CRON_SECRET and refuses a wrong one", async () => {
    expect((await call("Bearer anything-long-enough")).status).toBe(503);
    process.env.CRON_SECRET = "s3cret-for-the-nightly-sync";
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-of-same-len")).status).toBe(401);
    expect(syncEvents).not.toHaveBeenCalled();
  });

  it("syncs the next 60 days, removes only confirmed cancellations, and reports a summary", async () => {
    process.env.CRON_SECRET = "s3cret-for-the-nightly-sync";
    const res = await call("Bearer s3cret-for-the-nightly-sync");
    expect(res.status).toBe(200);
    const body = await res.json();
    const opts = vi.mocked(syncEvents).mock.calls[0][1];
    expect(opts.prune).toBe("confirmed");
    expect((new Date(opts.to).getTime() - new Date(opts.from).getTime()) / 86_400_000).toBe(60);
    expect(body.summary).toMatch(/1 new, 0 updated, 0 removed \(district 2, bookmyshow skipped\)/);
    expect(body.added).toEqual(["New gig"]);
  });
});
