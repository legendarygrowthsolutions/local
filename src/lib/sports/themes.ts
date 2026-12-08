/**
 * Per-sport character for sports pages: colours, the drawing in the page header, the intro line, how many
 * people usually share a court (for "₹X each"), and a beginner's guide. A sport without an entry here keeps the
 * plain sports look; add one to give it its own. Safe to import from client and server code.
 */

export interface SportStats {
  venues: number;
  courts: number;
  covered: number;
  /** Venues open till midnight or later. */
  lateVenues: number;
  city: string;
}

export type SportArtId = "pickleball" | "badminton" | "football" | "box-cricket" | "tennis" | "padel" | "table-tennis" | "snooker-pool" | "go-karting" | "paintball";

export interface SportTheme {
  slug: string;
  /** Header colours: background, ink on it, and the accent (lines, highlights). */
  colors: { bg: string; ink: string; accent: string; soft: string };
  /** Which drawing the header uses (see SportArt). */
  art: SportArtId;
  /** What the venue count's tag counts: courts, turfs, tables. Defaults to courts. */
  unit?: [one: string, many: string];
  /** One line under the heading, built from live numbers. */
  intro: (s: SportStats) => string;
  /** The usual game, for splitting the court price: "₹125 each for doubles". */
  split?: { players: number; label: string };
  /** The gear filter's label: "Paddles provided", "Rackets on rent". */
  gear: string;
  /** Header tag for venues with gear, e.g. "3 rent rackets". Leave out where courts usually provide it anyway. */
  gearTag?: (n: number) => string;
  beginner?: {
    title: string;
    lede: string;
    rules: { term: string; text: string }[];
    bring: string[];
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "most open till midnight" / "3 open till midnight" / nothing. */
const lateLine = (s: SportStats) => (s.lateVenues > s.venues / 2 ? "most open till midnight" : s.lateVenues ? `${s.lateVenues} open till midnight` : "");
/** "12 turfs across Nagpur, most open till midnight." */
const introOf = (one: string, many?: string) => (s: SportStats) => [`${plural(s.venues, one, many)} ${s.venues === 1 ? "in" : "across"} ${s.city}`, lateLine(s)].filter(Boolean).join(", ") + ".";

export const SPORT_THEMES: Record<string, SportTheme> = {
  pickleball: {
    slug: "pickleball",
    colors: { bg: "#1D4F8C", ink: "#FFFFFF", accent: "#D9F24A", soft: "#2A62A6" },
    art: "pickleball",
    intro: (s) =>
      [
        `${plural(s.venues, "place")} to play across ${s.city}`,
        lateLine(s),
      ]
        .filter(Boolean)
        .join(", ") + ".",
    split: { players: 4, label: "doubles" },
    // Courts generally provide paddles and balls, so no header tag; the filter finds the ones that say so.
    gear: "Paddles provided",
    beginner: {
      title: "New to pickleball?",
      lede: "Tennis on a badminton-sized court, with a solid paddle and a plastic ball. Courts provide paddles and balls, and most people rally on their first day.",
      rules: [
        { term: "Serve", text: "Underhand, below the waist, diagonally across. Only the serving side scores." },
        { term: "Let it bounce", text: "The serve and its return must each bounce once. After that you can volley." },
        { term: "The kitchen", text: "No volleys from the 7 ft zone either side of the net. Step in only to play a ball that has bounced." },
        { term: "Winning", text: "Games go to 11, win by 2. Doubles is the usual game, so book for four." },
      ],
      bring: ["Non-marking shoes (most courts insist)", "Water"],
    },
  },
  badminton: {
    slug: "badminton",
    // Court-mat green with white lines, and a shuttle-cork cream for highlights.
    colors: { bg: "#145C47", ink: "#FFFFFF", accent: "#F3EBD3", soft: "#1C7259" },
    art: "badminton",
    intro: (s) =>
      [`${plural(s.venues, s.covered === s.courts ? "indoor hall" : "hall")} across ${s.city}`, lateLine(s)].filter(Boolean).join(", ") + ".",
    split: { players: 4, label: "doubles" },
    gear: "Rackets on rent",
    gearTag: (n) => `${n} rent rackets`,
    beginner: {
      title: "New to badminton?",
      lede: "The fastest racket sport there is, but the basics take one evening. Every rally scores, so even beginners' games move quickly.",
      rules: [
        { term: "Serve", text: "Underhand, hit below the waist, diagonally into the box opposite. It must land past the short line near the net." },
        { term: "Scoring", text: "Every rally scores a point. Games go to 21, win by 2 (capped at 30). Best of three games." },
        { term: "Faults", text: "Shuttle lands out or doesn't clear the net, you touch the net, or hit it twice on your side." },
        { term: "The lines", text: "Doubles uses the full width; singles the inner sidelines. Doubles serves stop short of the back line." },
      ],
      bring: ["Non-marking shoes (courts insist)", "Your own shuttles (halls don't supply them)", "A racket, or rent one at the venue", "Water"],
    },
  },  football: {
    slug: "football",
    // Turf green, mown stripes, a lime highlight.
    colors: { bg: "#1D6532", ink: "#FFFFFF", accent: "#C8F26A", soft: "#257A3E" },
    art: "football",
    unit: ["turf", "turfs"],
    intro: introOf("turf"),
    split: { players: 10, label: "5-a-side" },
    gear: "Ball & bibs provided",
    beginner: {
      title: "New to turf football?",
      lede: "Small-sided games on artificial grass: 5 to 7 a side, short matches, plenty of touches. You don't need a team; book a slot and bring friends.",
      rules: [
        { term: "Teams", text: "5 to 7 a side, depending on the turf. Subs roll on and off whenever you like." },
        { term: "No sliding", text: "Most turfs ban slide tackles: the grass burns and it's a small space." },
        { term: "Out of play", text: "Ball over the line or into the net: kick it back in from where it went out. Some turfs play off the nets." },
        { term: "Keeper", text: "Take turns in goal. Many turfs keep the keeper inside the box." },
      ],
      bring: ["Turf shoes or trainers (no metal studs)", "Shin guards", "Two shirt colours, or use the bibs", "Water"],
    },
  },
  "box-cricket": {
    slug: "box-cricket",
    // Cherry-red ball, with a pitch-tan highlight.
    colors: { bg: "#7C1F24", ink: "#FFFFFF", accent: "#F2D59A", soft: "#93303A" },
    art: "box-cricket",
    unit: ["box", "boxes"],
    intro: introOf("box", "boxes"),
    split: { players: 12, label: "6-a-side" },
    gear: "Bat & ball provided",
    beginner: {
      title: "New to box cricket?",
      lede: "Cricket in a netted box on turf: short innings, small teams, and every shot stays in play. A full game fits in an hour.",
      rules: [
        { term: "Teams", text: "Usually 6 to 8 a side, with 5 to 8 overs each. Everyone bats and bowls." },
        { term: "Runs", text: "Each venue scores shots off the side and back nets its own way. Read the board before the first ball." },
        { term: "Out", text: "Bowled, caught or run out, as usual. Many boxes also count a catch off the roof net." },
        { term: "The ball", text: "A tennis or soft ball, bowled overarm or underarm as the box allows. No hard leather balls." },
      ],
      bring: ["Sports shoes", "Water", "Your own bat if you have a favourite"],
    },
  },
  tennis: {
    slug: "tennis",
    // Clay court, with a ball-yellow highlight.
    colors: { bg: "#A9472A", ink: "#FFFFFF", accent: "#E6F25A", soft: "#BC5A37" },
    art: "tennis",
    intro: introOf("place", "places to play"),
    split: { players: 2, label: "singles" },
    gear: "Rackets on rent",
    gearTag: (n) => `${n} rent rackets`,
    beginner: {
      title: "New to tennis?",
      lede: "Two or four players, a racket each, and a ball that bounces once. A coached hour gets most beginners rallying.",
      rules: [
        { term: "Serve", text: "From behind the baseline, diagonally into the service box opposite. You get two tries." },
        { term: "Scoring", text: "Points go 15, 30, 40, game. At 40–40 (deuce) you need two points in a row." },
        { term: "Sets", text: "First to 6 games, by 2. At 6–6, a tiebreak to 7 decides it." },
        { term: "The lines", text: "A ball touching the line is in. Singles uses the inner sidelines, doubles the outer." },
      ],
      bring: ["Tennis shoes (non-marking on hard courts)", "Balls (many courts don't supply them)", "A racket, or rent one", "Water"],
    },
  },
  padel: {
    slug: "padel",
    // Blue-teal glass box, with a ball-yellow highlight.
    colors: { bg: "#0D6773", ink: "#FFFFFF", accent: "#F5E04A", soft: "#16808D" },
    art: "padel",
    intro: introOf("place", "places to play"),
    split: { players: 4, label: "doubles" },
    gear: "Rackets on rent",
    gearTag: (n) => `${n} rent rackets`,
    beginner: {
      title: "New to padel?",
      lede: "Doubles tennis in a glass box, with a solid racket and underhand serves. The walls keep the ball in play, so rallies run long from day one.",
      rules: [
        { term: "Always doubles", text: "Four players on a court a third the size of tennis. Book for four." },
        { term: "Serve", text: "Bounce the ball, hit it below the waist, diagonally into the box opposite." },
        { term: "The walls", text: "After one bounce the ball can come off the glass and stay in play. It can't hit the glass before it bounces." },
        { term: "Scoring", text: "Same as tennis: 15, 30, 40, game; sets to 6." },
      ],
      bring: ["Court shoes", "Water", "A racket, or rent one"],
    },
  },
  "table-tennis": {
    slug: "table-tennis",
    // Charcoal, a paddle-red highlight, a table-blue court.
    colors: { bg: "#23262E", ink: "#FFFFFF", accent: "#F25C54", soft: "#1F4E9C" },
    art: "table-tennis",
    unit: ["table", "tables"],
    intro: introOf("place", "places to play"),
    split: { players: 2, label: "singles" },
    gear: "Bats provided",
    beginner: {
      title: "New to table tennis?",
      lede: "Quick to learn, hard to master. Venues have bats and balls, so you only need to turn up.",
      rules: [
        { term: "Serve", text: "Toss the ball up from a flat palm and hit it so it bounces once on your side, then once on theirs." },
        { term: "Scoring", text: "Every rally scores. Games go to 11, win by 2. Serve changes every two points." },
        { term: "Let", text: "A serve that clips the net and lands in is replayed." },
        { term: "Doubles", text: "Serve from the right half to the right half, then partners take turns hitting." },
      ],
      bring: ["Flat-soled shoes", "Water"],
    },
  },
  "snooker-pool": {
    slug: "snooker-pool",
    // Baize green, a brass highlight.
    colors: { bg: "#0C4430", ink: "#FFFFFF", accent: "#E9C46A", soft: "#13603F" },
    art: "snooker-pool",
    unit: ["table", "tables"],
    intro: introOf("lounge"),
    split: { players: 2, label: "two players" },
    gear: "Cues provided",
    beginner: {
      title: "New to snooker or pool?",
      lede: "You book a table by the slot. Cues, chalk and balls are at the table, so just turn up.",
      rules: [
        { term: "Pool (8-ball)", text: "One side pots the solids, the other the stripes. Clear yours, then pot the black to win." },
        { term: "Snooker", text: "Pot a red (1 point), then a colour (2 to 7), and repeat. Once the reds are gone, colours in order." },
        { term: "Fouls", text: "Potting the white, or hitting the wrong ball first, gives your opponent points or the white in hand." },
        { term: "Etiquette", text: "Keep one foot on the floor when you play, and don't sit on the table." },
      ],
      bring: ["Nothing. Cues and chalk are provided"],
    },
  },
  "go-karting": {
    slug: "go-karting",
    // Asphalt, with a racing-orange highlight.
    colors: { bg: "#1E1F24", ink: "#FFFFFF", accent: "#FF7A1A", soft: "#34353C" },
    art: "go-karting",
    unit: ["track", "tracks"],
    intro: (s) => `${plural(s.venues, "track")} ${s.venues === 1 ? "in" : "across"} ${s.city}. Tracks usually hand you a helmet and a quick briefing.`,
    gear: "Helmets provided",
    beginner: {
      title: "First time karting?",
      lede: "Sessions usually start with a short safety briefing, and tracks lend helmets. Ask about minimum age and height when you book.",
      rules: [
        { term: "Pedals", text: "Right foot on the throttle, left foot on the brake. Never press both at once." },
        { term: "Flags", text: "Yellow: slow down, no overtaking. Blue: let the faster kart past. Chequered: your session is over." },
        { term: "Corners", text: "Brake before the turn in a straight line, then accelerate out. Smooth beats fast." },
        { term: "Contact", text: "No bumping. A spin means stop, hand up, and wait for a marshal." },
      ],
      bring: ["Closed shoes", "A hair tie for long hair", "No loose scarves or dupattas"],
    },
  },
  paintball: {
    slug: "paintball",
    // Camouflage olive, with a splat-pink highlight.
    colors: { bg: "#2F3A22", ink: "#FFFFFF", accent: "#FF5FA2", soft: "#3E4B2D" },
    art: "paintball",
    unit: ["arena", "arenas"],
    intro: (s) => `${plural(s.venues, "arena")} ${s.venues === 1 ? "in" : "across"} ${s.city}. Venues usually supply the mask, marker and paint.`,
    gear: "Gear provided",
    beginner: {
      title: "First time playing paintball?",
      lede: "Two teams, a field full of cover, and paint that stings a little. Venues usually brief you and kit you out before the first game; arrive 15 minutes early.",
      rules: [
        { term: "Masks on", text: "Your mask stays on the whole time you're in the field, even after you're out." },
        { term: "Hits", text: "A paint mark that breaks on you counts. Raise your marker, call \"hit\" and walk off." },
        { term: "Games", text: "Usually short rounds: wipe out the other team or capture their flag." },
        { term: "Close range", text: "Don't fire point-blank. Most fields have a surrender rule up close." },
      ],
      bring: ["Closed shoes with grip", "Long sleeves you don't mind getting messy", "A change of clothes"],
    },
  },
};

export const sportTheme = (slug?: string | null) => (slug ? SPORT_THEMES[slug] : undefined);

/** "₹125 each for doubles": an hourly court price split across the sport's usual game, or null if it has none. */
export function perPlayer(slug: string | null | undefined, hourly: number) {
  const split = sportTheme(slug)?.split;
  if (!split || !hourly) return null;
  return { each: Math.ceil(hourly / split.players), players: split.players, label: split.label };
}

/** Time-of-day bands for "when can I play" (IST minutes from midnight; `to` may be 1440). */
export const PLAY_BANDS = [
  { id: "sunrise", label: "Sunrise", hint: "5–9 AM", from: 300, to: 540 },
  { id: "day", label: "Daytime", hint: "9 AM–5 PM", from: 540, to: 1020 },
  { id: "evening", label: "After work", hint: "5–10 PM", from: 1020, to: 1320 },
  { id: "late", label: "Late night", hint: "After 10 PM", from: 1320, to: 1440 },
] as const;
export type PlayBandId = (typeof PLAY_BANDS)[number]["id"];
export const isPlayBand = (v: unknown): v is PlayBandId => PLAY_BANDS.some((b) => b.id === v);

/** "Paddles and balls are included", "Rental Equipment", "Sports equipment available on rent: Rackets". */
const GEAR = /(paddles?|rackets?|racquets?|bats?|cues?|helmets?|equipment|gear)\b[^.]{0,40}\b(available|provided|included|on rent|for rent|on hire)|\b(rental|rent(ed)?) (equipment|paddles?|rackets?|gear)\b|equipment on rent/i;
export function rentsGear(v: { amenities: string[]; thingsToKnow: string[] }) {
  return [...v.amenities, ...v.thingsToKnow].some((t) => GEAR.test(t));
}
