import { describe, expect, it } from "vitest";
import { counterOpen, eventDay, todaySession } from "./day";

const SIX = 6 * 60;
const at = (s: string) => new Date(`2026-12-${s}:00+05:30`);
const session = (day: number, from: string, to: string, endDay = day) => ({ id: `d${day}`, startsAt: `2026-12-${day}T${from}:00+05:30`, endsAt: `2026-12-${endDay}T${to}:00+05:30` });
const days = [23, 24, 25, 26].map((d) => session(d, "12:00", "22:00"));

describe("which event day it is", () => {
  it.each([
    ["22T23:59", null, "2026-12-22"], // nothing was on the night before the first day
    ["23T00:15", "d23", "2026-12-23"],
    ["23T23:59", "d23", "2026-12-23"],
    ["24T00:15", "d23", "2026-12-23"],
    ["24T05:59", "d23", "2026-12-23"],
    ["24T06:00", "d24", "2026-12-24"],
    ["26T23:59", "d26", "2026-12-26"],
    ["27T00:15", "d26", "2026-12-26"], // the last night: no fifth day
    ["27T05:59", "d26", "2026-12-26"],
    ["27T06:00", null, "2026-12-27"],
  ])("%s IST", (when, id, day) => {
    expect(todaySession(days, at(when), SIX)?.id ?? null).toBe(id);
    expect(eventDay(days, at(when), SIX)).toBe(day);
  });

  it("a day that starts at sunrise takes over three hours before it starts", () => {
    const mornings = [session(23, "06:30", "11:00"), session(24, "06:30", "11:00")];
    expect(eventDay(mornings, at("24T03:29"), SIX)).toBe("2026-12-23");
    expect(eventDay(mornings, at("24T03:30"), SIX)).toBe("2026-12-24");
  });

  it("a night that runs past 6 AM is one day until it ends", () => {
    expect(eventDay([session(23, "20:00", "08:00", 24)], at("24T07:00"), SIX)).toBe("2026-12-23");
    expect(eventDay([session(23, "20:00", "08:00", 24)], at("24T08:00"), SIX)).toBe("2026-12-24");
  });

  it("one session across several dates keeps each date", () => {
    const run = [session(23, "10:00", "20:00", 26)];
    expect(eventDay(run, at("25T15:00"), SIX)).toBe("2026-12-25");
  });
});

it("the counter sells for a day until 6 AM after it", () => {
  expect(counterOpen(days[3].endsAt, at("26T23:59"), SIX)).toBe(true);
  expect(counterOpen(days[3].endsAt, at("27T05:59"), SIX)).toBe(true);
  expect(counterOpen(days[3].endsAt, at("27T06:00"), SIX)).toBe(false);
  // Ending after midnight never closes earlier than it used to (the end of that date).
  expect(counterOpen("2026-12-27T01:00:00+05:30", at("27T20:00"), SIX)).toBe(true);
});

describe("the event sets when its day ends", () => {
  it.each([
    [0, "24T00:15", "2026-12-24"],
    [3 * 60, "24T02:59", "2026-12-23"],
    [3 * 60, "24T03:00", "2026-12-24"],
    [8 * 60, "24T07:59", "2026-12-23"],
    [8 * 60, "24T08:00", "2026-12-24"],
  ])("%i minutes after midnight, at %s", (ends, when, day) => {
    expect(eventDay(days, at(when), ends)).toBe(day);
    expect(todaySession(days, at(when), ends)?.startsAt.slice(0, 10)).toBe(day);
    expect(counterOpen(days[0].endsAt, at(when), ends)).toBe(day === "2026-12-23");
  });

  it("midnight means plain dates for money, even in a night listed to run later; its entry still works", () => {
    const late = [session(23, "18:00", "02:00", 24)];
    expect(eventDay(late, at("24T01:00"), 0)).toBe("2026-12-24");
    expect(todaySession(late, at("24T01:00"), 0)?.id).toBe("d23");
  });
});
