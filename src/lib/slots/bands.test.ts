import { describe, expect, it } from "vitest";
import type { Slot, SlotStatus } from "@/contracts";
import { earlier, firstFreeByBand } from "./bands";

const DATE = "2026-12-08";
const slot = (startMins: number, len: number, status: SlotStatus = "available"): Slot => ({
  startMins,
  endMins: startMins + len,
  startsAt: `${DATE}T${String(Math.floor(startMins / 60)).padStart(2, "0")}:${String(startMins % 60).padStart(2, "0")}:00+05:30`,
  price: 500,
  peak: false,
  status,
});

describe("firstFreeByBand", () => {
  it("finds the earliest free start in each band", () => {
    const slots = [slot(360, 60), slot(420, 60), slot(1080, 60), slot(1380, 60)];
    const r = firstFreeByBand(slots, 60, DATE);
    expect(r.sunrise?.startMins).toBe(360);
    expect(r.day).toBeUndefined();
    expect(r.evening?.startMins).toBe(1080);
    expect(r.late?.startMins).toBe(1380);
  });

  it("skips booked, held, blocked and past slots", () => {
    const slots = [slot(1020, 60, "booked"), slot(1080, 60, "held"), slot(1140, 60, "blocked"), slot(360, 60, "past"), slot(1200, 60)];
    const r = firstFreeByBand(slots, 60, DATE);
    expect(r.sunrise).toBeUndefined();
    expect(r.evening?.startMins).toBe(1200);
  });

  it("needs a back-to-back run as long as the minimum booking", () => {
    // 30-minute slots, 60-minute minimum: 6:00 is free but 6:30 is booked, so the first start is 7:00.
    const slots = [slot(360, 30), slot(390, 30, "booked"), slot(420, 30), slot(450, 30)];
    expect(firstFreeByBand(slots, 60, DATE).sunrise?.startMins).toBe(420);
  });

  it("returns nothing when no run is long enough", () => {
    const slots = [slot(360, 30), slot(390, 30, "booked"), slot(420, 30)];
    expect(firstFreeByBand(slots, 60, DATE).sunrise).toBeUndefined();
  });

  it("files a run under the band it starts in", () => {
    const slots = [slot(1290, 30), slot(1320, 30)];
    const r = firstFreeByBand(slots, 60, DATE);
    expect(r.evening?.startMins).toBe(1290);
    expect(r.late).toBeUndefined();
  });
});

describe("earlier", () => {
  it("prefers the earlier date, then the earlier time", () => {
    const a = { date: "2026-12-08", startMins: 1200, startsAt: "" };
    const b = { date: "2026-12-09", startMins: 360, startsAt: "" };
    const c = { date: "2026-12-08", startMins: 1080, startsAt: "" };
    expect(earlier(a, b)).toBe(a);
    expect(earlier(a, c)).toBe(c);
    expect(earlier(undefined, b)).toBe(b);
  });
});
