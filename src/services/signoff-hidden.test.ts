
import { describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db";
import { resolveCategory } from "./catalog";
import { allIndexablePaths } from "./discover";

// Pin the clock inside the seeded Nagpur window, matching discover.test.ts.
const CLOCK = new Date("2026-10-01T06:00:00+05:30");
vi.setSystemTime(CLOCK);
setupTestDb(CLOCK);

describe("hidden categories are not routed or indexed", () => {
  it("resolveCategory returns null for the hidden private-event category", async () => {
    expect(await resolveCategory("private-event")).toBeNull();
  });

  it("allIndexablePaths emits no path containing private-event", async () => {
    const paths = await allIndexablePaths();
    expect(paths.some((p) => p.path.includes("private-event"))).toBe(false);
  });

  it("allIndexablePaths still emits a visible top-level category", async () => {
    const paths = await allIndexablePaths();
    expect(paths.some((p) => p.path === "/nagpur/events")).toBe(true);
  });
});
