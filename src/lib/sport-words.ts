/**
 * What a sport is played on, for headings: "Pickleball courts", "Football turfs", "Table tennis tables".
 * Sports you book as a session ("Go-karting", "Paintball") or a lounge ("Snooker & pool") keep their bare name.
 */
const PLACES: [RegExp, (name: string) => string, string][] = [
  [/karting|paintball/i, (n) => n, "Pick a slot, gear up, go."],
  [/snooker|pool|billiard/i, (n) => `${n} tables`, "Pick a table, pick a slot, play."],
  [/table tennis/i, (n) => `${n} tables`, "Pick a table, pick a slot, play."],
  [/box cricket/i, (n) => `${n} grounds`, "Pick a box, pick a slot, play."],
  [/football|futsal/i, (n) => `${n} turfs`, "Pick a turf, pick a slot, play."],
];
const match = (name?: string) => (name ? PLACES.find(([re]) => re.test(name)) : undefined);

/** "Pickleball" → "Pickleball courts"; "Go-karting" stays as is. */
export function sportPlaces(sportName: string) {
  const m = match(sportName);
  return m ? m[1](sportName) : `${sportName} courts`;
}

/** The line under a sports page heading. */
export function sportBlurb(sportName?: string) {
  return match(sportName)?.[2] ?? "Pick a court, pick a slot, play.";
}
