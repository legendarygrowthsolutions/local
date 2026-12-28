import { describe, expect, it } from "vitest";
import { likelySame, sameEvent, titleSim, type MatchCand, type PartyCand } from "./match";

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

// Real copies from the December 2026 sync.
describe("likelySame", () => {
  const p = (src: string, title: string, patch: Partial<PartyCand> = {}): PartyCand => ({ ...c(src, title), address: "", host: "", price: null, kind: "music", ...patch });
  const NYE = "2026-12-31T20:00:00+05:30";
  const skylite = p("district", "New Year's Eve 2027 – The Grand DJ Night | Skylite Lounge, Nagpur", { venue: "Skylite Lounge", address: "Khasra 317, 4th Floor, Fortune Mall, Munje Chowk, Zone 4, Sitabuldi, Nagpur", host: "SKY LITE", start: NYE, lat: 21.14101, lng: 79.08162, price: 1500 });
  const blast = p("ticketwings", "31st Blast Under the Sky New Year Blast", { venue: "Fortune Mall", address: "Fortune Mall, Nagpur, Nagpur", host: "Fortune Mall", start: NYE, lat: 21.14089, lng: 79.08203, price: 1500 });

  it("merges one party sold under two names", () => {
    expect(sameEvent(skylite, blast)).toMatchObject({ same: false, possible: true });
    expect(likelySame(skylite, blast)).toEqual(["same building", "both new year events", "same price ₹1500"]);
    expect(likelySame(blast, skylite)).not.toBeNull();
    // Named after the bar itself: the occasion is enough, whatever the price.
    expect(likelySame(skylite, { ...blast, venue: "Sky Lite", price: 999 })).toEqual(["same venue", "both new year events"]);
  });

  it("needs more than the building: two parties in one mall stay apart", () => {
    expect(likelySame(skylite, { ...blast, price: 999 })).toBeNull();
    expect(likelySame(skylite, { ...blast, start: "2026-12-31T20:30:00+05:30" })).toBeNull();
    expect(likelySame(skylite, { ...blast, title: "Christmas Blast" })).toBeNull();
    expect(likelySame({ ...skylite, address: "Mount Road, Sadar" }, { ...blast, venue: "Mount Road" })).toBeNull();
  });

  it("keeps different events at one place apart", () => {
    const xmas = p("ticketwings", "Christmas Party", { venue: "Lush House In-Between", host: "Lush House In-Between", start: "2026-12-20T19:00:00+05:30", lat: 21.15148, lng: 79.0775, price: 1099 });
    const football = p("district", "Screening of Nottingham vs Everton at The Studs Nagpur", { venue: "The Studs - Sports Bar & Grill", host: "Ambros World Foods", start: "2026-12-20T19:30:00+05:30", lat: 21.15119, lng: 79.07573, price: 199, kind: "screenings" });
    expect(likelySame(xmas, football)).toBeNull();
    const studs = { venue: "The Studs Sports Bar & Grill - All Day Diner", price: 199 };
    expect(likelySame(football, { ...football, ...studs, src: "ticketwings", title: "Screening of Liverpool vs Leeds" })).toBeNull();
    expect(likelySame(football, { ...football, ...studs, src: "ticketwings", title: "Sufi Night", kind: "music" })).toBeNull();
    expect(likelySame({ ...football, kind: "theatre", title: "Natsamrat" }, { ...football, ...studs, src: "ticketwings", kind: "theatre", title: "Hamlet" })).toBeNull();
  });
});
