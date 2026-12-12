import { describe, expect, it } from "vitest";
import { sameEvent, titleSim, type MatchCand } from "./match";

const STUDS = { lat: 21.1532, lng: 79.0721 };
const c = (src: string, title: string, patch: Partial<MatchCand> = {}): MatchCand => ({ src, title, venue: "The Studs Nagpur", start: "2026-12-12T20:00:00+05:30", ...STUDS, geo: true, ...patch });

// Title pairs are real ones from a sync of Nagpur events (December 2026).
describe("sameEvent", () => {
  it("merges the same event on two platforms despite different wording", () => {
    for (const [a, b] of [
      ["Kahanibaaz by Ashish Vidyarthi", "Kahanibaaz By Ashish Vidyarthi | Nagpur"],
      ["Altaf Raja | Sufi Baithak", "Altaf Raja: Ishq-e-Sufiyana"],
      ["The Yellow Diary: In Case We Forget Tour", "The Yellow Diary - ICWF Tour// Nagpur"],
      ["Sham-e-Baithak by Swantay Sukh", "Sham E Baithak By Swatay Sukh Nagpur"],
      ["Desi After Dark | Sunday", "Desi After Dark 2.0"],
    ])
      expect(sameEvent(c("district", a, { venue: "Some Hall" }), c("ticketwings", b, { venue: "Some Hall, Nagpur" })).same, `${a} / ${b}`).toBe(true);
  });

  it("keeps two different events at one venue apart, on one platform or two", () => {
    const sufi = "Dil Se Sufi – Live with Hameed Khan at The Studs Nagpur";
    const match = "Screening of Liverpool vs Leeds at The Studs Nagpur";
    expect(sameEvent(c("district", sufi), c("district", match))).toMatchObject({ same: false, possible: false });
    // Across platforms it is flagged for a look, not merged.
    expect(sameEvent(c("district", sufi), c("ticketwings", match))).toMatchObject({ same: false, possible: true });
    expect(sameEvent(c("district", "Saturday Night Live Music at The Studs Nagpur"), c("district", "Saturday Night Live Music ft. Nilikesh at The Studs Nagpur")).same).toBe(true);
  });

  it("needs the same start (within half an hour) and, when both places are known, the same part of town", () => {
    const a = c("bookmyshow", "Gar Ijaazat Ho by Psycho Shayar");
    const b = c("district", "Gar Ijaazat Ho By Psycho Shayar");
    expect(sameEvent(a, b).same).toBe(true);
    expect(sameEvent(a, { ...b, start: "2026-12-12T20:30:00+05:30" }).same).toBe(true);
    expect(sameEvent(a, { ...b, start: "2026-12-12T21:00:00+05:30" }).same).toBe(false);
    expect(sameEvent(a, { ...b, start: "2026-12-13T20:00:00+05:30" }).same).toBe(false);
    expect(sameEvent(a, { ...b, lat: STUDS.lat + 0.01 }).same).toBe(true); // ~1.1 km: pins differ between platforms
    expect(sameEvent(a, { ...b, lat: STUDS.lat + 0.03 }).same).toBe(false); // ~3.3 km: another venue
    // One side has no real venue yet ("to be announced"): the title decides.
    expect(sameEvent(a, { ...b, lat: STUDS.lat + 0.03, geo: false }).same).toBe(true);
    expect(sameEvent(c("bookmyshow", "Altaf Raja | Sufi Baithak"), c("district", "Altaf Raja: Ishq-e-Sufiyana", { geo: false })).same).toBe(false);
  });
});

describe("titleSim", () => {
  it("ignores the venue's name and filler words, but not when the title is the venue", () => {
    expect(titleSim("Screening of Liverpool vs Leeds at The Studs Nagpur", "Dil Se Sufi at The Studs Nagpur", ["The Studs Nagpur"])).toBe(0);
    expect(titleSim("Winter Yard", "Winter Yard: Christmas Edition", ["Winter Yard"])).toBe(1);
    expect(titleSim("Papon Live in Concert", "Papon India Tour")).toBe(1);
    expect(titleSim("", "Anything")).toBe(0);
  });
});
