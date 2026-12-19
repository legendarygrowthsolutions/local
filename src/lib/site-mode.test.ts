import { afterEach, describe, expect, it } from "vitest";
import { eventOnSale, openWhileComingSoon } from "./site-mode";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("coming-soon mode", () => {
  it("serves the landing, policies, contact and the work areas; nothing else", () => {
    process.env.SITE_MODE = "coming-soon";
    delete process.env.SITE_OPEN_EVENTS;
    for (const p of ["/", "/contact", "/legal", "/legal/terms", "/host", "/host/login", "/host/listings/l-x", "/admin", "/ops/l-x"]) expect(openWhileComingSoon(p)).toBe(true);
    for (const p of ["/nagpur", "/nagpur/e/decfy-2026", "/login", "/book/e/l-x", "/me/bookings", "/hosting"]) expect(openWhileComingSoon(p)).toBe(false);
    expect(eventOnSale("decfy-2026")).toBe(false);
  });

  it("opens the listed events and what buying one needs (soft launch)", () => {
    process.env.SITE_MODE = "coming-soon";
    process.env.SITE_OPEN_EVENTS = " DecFY-2026 , other-show";
    for (const p of ["/nagpur/e/decfy-2026", "/nagpur/e/decfy-2026/opengraph-image", "/login", "/onboarding", "/book/e/l-1", "/book/pay/bk-1", "/book/done/bk-1", "/me", "/me/bookings", "/me/bookings/bk-1"])
      expect(openWhileComingSoon(p)).toBe(true);
    for (const p of ["/nagpur/e/winter-carnival", "/nagpur", "/nagpur/events", "/book/v/v-1/x", "/me/saved", "/x/token"]) expect(openWhileComingSoon(p)).toBe(false);
    expect(eventOnSale("decfy-2026")).toBe(true);
    expect(eventOnSale("winter-carnival")).toBe(false);
  });

  it("puts everything on sale once launched", () => {
    delete process.env.SITE_MODE;
    expect(eventOnSale("anything")).toBe(true);
  });
});
