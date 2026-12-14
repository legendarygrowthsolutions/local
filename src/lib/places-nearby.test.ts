import { describe, expect, it } from "vitest";
import { formatKm, rankNearby, rankSimilar, type NearbyCandidate } from "./places-nearby";

// ~0.009° latitude ≈ 1 km.
const at = (id: string, dLatKm: number, over: Partial<NearbyCandidate> = {}): NearbyCandidate => ({
  id,
  hostId: `h_${id}`,
  type: "restaurant",
  areaId: null,
  lat: 21.15 + dLatKm * 0.009,
  lng: 79.08,
  cuisines: [],
  ...over,
});

const target = at("t", 0, { hostId: "h_t", areaId: "a1", cuisines: ["Indian", "Chinese"] });

describe("rankSimilar", () => {
  it("leaves out the target, its brand, other types, excluded ids and far places", () => {
    const r = rankSimilar(target, [
      target,
      at("same-brand", 0.1, { hostId: "h_t" }),
      at("cafe", 0.1, { type: "cafe" }),
      at("excluded", 0.1),
      at("far", 20),
      at("ok", 2),
    ], { exclude: new Set(["excluded"]) });
    expect(r.map((x) => x.item.id)).toEqual(["ok"]);
  });

  it("prefers shared cuisine and the same area over a little distance", () => {
    const r = rankSimilar(target, [at("near", 0.5), at("indian", 1.2, { cuisines: ["indian"] }), at("area", 0.8, { areaId: "a1" })]);
    expect(r.map((x) => x.item.id)).toEqual(["indian", "area", "near"]);
    expect(r[0].shared).toEqual(["indian"]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: 10 }, (_, i) => at(`p${i}`, i * 0.3));
    expect(rankSimilar(target, many, { limit: 4 })).toHaveLength(4);
  });
});

describe("rankNearby", () => {
  it("mixes types, closest first, within the radius", () => {
    const r = rankNearby(target, [
      at("c1", 0.1, { type: "cafe" }),
      at("c2", 0.2, { type: "cafe" }),
      at("c3", 0.3, { type: "cafe" }),
      at("bar", 0.4, { type: "bar" }),
      at("rest", 0.1),
      at("park-far", 6, { type: "park" }),
    ], { perType: 2 });
    expect(r.map((x) => x.item.id)).toEqual(["c1", "c2", "bar"]);
  });
});

describe("formatKm", () => {
  it("rounds to 50 m below 1 km, one decimal above", () => {
    expect(formatKm(0.34)).toBe("350 m");
    expect(formatKm(0.01)).toBe("50 m");
    expect(formatKm(1.24)).toBe("1.2 km");
    expect(formatKm(12.4)).toBe("12 km");
  });
});
