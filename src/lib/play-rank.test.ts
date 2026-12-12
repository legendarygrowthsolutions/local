import { describe, expect, it } from "vitest";
import { rankGames, rankVenues } from "./play-rank";

// Nagpur: Sitabuldi (centre), Dharampeth (~3 km west), Koradi (~12 km north).
const sitabuldi = { lat: 21.1458, lng: 79.0882 };
const dharampeth = { lat: 21.1391, lng: 79.0596 };
const koradi = { lat: 21.2466, lng: 79.0975 };
const game = (id: string, venue: { lat: number; lng: number }, startsAt: string) => ({ id, venue, startsAt });

describe("ranking open games", () => {
  const games = [
    game("far-soon", koradi, "2026-12-11T10:00:00.000Z"),
    game("near-late", dharampeth, "2026-12-12T10:00:00.000Z"),
    game("here-later", sitabuldi, "2026-12-11T14:00:00.000Z"),
    game("here-sooner", sitabuldi, "2026-12-11T12:00:00.000Z"),
  ];

  it("puts the nearest venue first, and the soonest game first at the same venue", () => {
    const ranked = rankGames(games, sitabuldi);
    expect(ranked.map((r) => r.game.id)).toEqual(["here-sooner", "here-later", "near-late", "far-soon"]);
    expect(ranked[0].km).toBe(0);
    expect(ranked[2].km).toBeGreaterThan(2);
    expect(ranked[2].km).toBeLessThan(4);
    expect(ranked[3].km).toBeGreaterThan(10);
  });

  it("re-orders for a player somewhere else", () => {
    expect(rankGames(games, koradi).map((r) => r.game.id)).toEqual(["far-soon", "here-sooner", "here-later", "near-late"]);
  });

  it("falls back to the soonest game, with no distances, when we don't know where the player is", () => {
    const ranked = rankGames(games, null);
    expect(ranked.map((r) => r.game.id)).toEqual(["far-soon", "here-sooner", "here-later", "near-late"]);
    expect(ranked.every((r) => r.km === null)).toBe(true);
  });

  it("orders venues by distance, or by name without a position", () => {
    const venues = [{ name: "Zed", ...sitabuldi }, { name: "Alpha", ...koradi }, { name: "Mid", ...dharampeth }];
    expect(rankVenues(venues, sitabuldi).map((v) => v.name)).toEqual(["Zed", "Mid", "Alpha"]);
    expect(rankVenues(venues, null).map((v) => v.name)).toEqual(["Alpha", "Mid", "Zed"]);
  });
});
