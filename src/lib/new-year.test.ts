import { describe, expect, it } from "vitest";
import type { ListingCard } from "@/contracts";
import { newYearCountdown, newYearFaq } from "./new-year";

const card = (o: Partial<ListingCard>) => ({ title: "Party", venueName: "", areaName: "", startsAt: "2026-12-31T20:00:00+05:30", priceFrom: null, ...o }) as ListingCard;
const answers = (items: ListingCard[]) => newYearFaq("Nagpur", "2026-12-31", items).map((f) => f.a).join("\n");

it("counts down to the night", () => {
  const on = (s: string) => newYearCountdown("2026-12-31", new Date(`${s}:00+05:30`));
  expect(on("2026-10-01T12:00")).toBeNull();
  expect(on("2026-12-28T23:59")).toBe("3 days to go");
  expect(on("2026-12-30T00:01")).toBe("Tomorrow night");
  expect(on("2026-12-31T20:00")).toBe("Tonight");
  expect(on("2027-01-01T01:00")).toBe("Happy New Year");
});

describe("New Year FAQ", () => {
  it("answers from the listed events", () => {
    const a = answers([
      card({ title: "Ball Drop at The Studs", venueName: "The Studs", areaName: "Civil Lines", priceFrom: 1500, startsAt: "2026-12-31T21:00:00+05:30" }),
      card({ title: "Sunburn", venueName: "Fortune Mall", areaName: "Sitabuldi", priceFrom: 499, startsAt: "2026-12-31T18:00:00+05:30" }),
      // Repeats: its card carries an earlier date, which isn't a New Year's Eve start time.
      card({ title: "Open mic", venueName: "Venue to be announced", areaName: "Nagpur", startsAt: "2026-12-29T10:00:00+05:30" }),
    ]);
    expect(a).toContain("3 events in Nagpur on Thursday, 31 December 2026: Ball Drop at The Studs, Sunburn (Fortune Mall) and Open mic.");
    expect(a).toContain("₹499, for Sunburn");
    expect(a).toContain("₹1,500, for Ball Drop");
    expect(a).toContain("from 6 PM to 9 PM");
    expect(a).toContain("Civil Lines (1) and Sitabuldi (1)");
  });

  it("leaves out what the listings can't answer", () => {
    expect(newYearFaq("Nagpur", "2026-12-31", [])).toEqual([]);
    expect(newYearFaq("Nagpur", "2026-12-31", [card({})])).toHaveLength(2);
  });
});
