import { describe, expect, it } from "vitest";
import { eventTheme, eventThemeForPath } from "./event-theme";

describe("event themes", () => {
  it("themes only the listed events", () => {
    expect(eventTheme("nagpur", "kite-carnival-2-0")).toBe("kite");
    expect(eventTheme("pune", "kite-carnival-2-0")).toBeNull();
    expect(eventTheme("nagpur", "decfy-2026")).toBeNull();
  });
  it("matches the event's own page, not pages under it or elsewhere", () => {
    expect(eventThemeForPath("/nagpur/e/kite-carnival-2-0")).toBe("kite");
    expect(eventThemeForPath("/nagpur/e/kite-carnival-2-0/")).toBe("kite");
    expect(eventThemeForPath("/nagpur/e/kite-carnival-2-0/wallet")).toBeNull();
    expect(eventThemeForPath("/nagpur/kite-carnival-2-0")).toBeNull();
    expect(eventThemeForPath("/")).toBeNull();
  });
});
