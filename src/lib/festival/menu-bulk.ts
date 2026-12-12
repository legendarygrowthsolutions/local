/**
 * Adding many menu items at once: the vendor pastes or types one item per line, name first and
 * price last ("Pav Bhaji, 120", "Cold Coffee 80", or two cells copied from a spreadsheet).
 * Pure text handling, shared by the screen (live preview) and its test.
 */

export const BULK_MAX_ITEMS = 100;
export const ITEM_NAME_MAX = 60;
export const ITEM_PRICE_MAX = 100_000;

export interface BulkLine {
  name: string;
  price: number;
}

export interface BulkProblem {
  /** 1-based line number in what was typed. */
  line: number;
  text: string;
  why: string;
}

export interface BulkParse {
  items: BulkLine[];
  problems: BulkProblem[];
}

/** Menu names are compared without case or extra spaces: "cold  coffee" is "Cold Coffee". */
export const menuNameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

// Name, then any separator, then a whole-rupee price with an optional ₹ / Rs before or after it.
const LINE = /^(.*?)[\s,;:|=\t–—-]*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)\s*(?:\/-|₹|rs\.?|inr)?$/i;

export function parseMenuLines(text: string, existingNames: string[] = []): BulkParse {
  const taken = new Set(existingNames.map(menuNameKey));
  const seen = new Set<string>();
  const items: BulkLine[] = [];
  const problems: BulkProblem[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^\s*[-•*]\s+/, "").trim();
    if (!line) return;
    const bad = (why: string) => problems.push({ line: i + 1, text: line, why });
    const m = line.match(LINE);
    const name = (m?.[1] ?? "").trim().replace(/\s+/g, " ");
    if (!m || !name) return bad("Needs a name and a price, like: Pav Bhaji, 120");
    const price = Number(m[2].replace(/,/g, ""));
    if (name.length > ITEM_NAME_MAX) return bad(`Name is longer than ${ITEM_NAME_MAX} characters`);
    if (price > ITEM_PRICE_MAX) return bad(`Price is above ₹${ITEM_PRICE_MAX.toLocaleString("en-IN")}`);
    const key = menuNameKey(name);
    if (taken.has(key)) return bad("Already on the menu");
    if (seen.has(key)) return bad("Listed twice");
    if (items.length >= BULK_MAX_ITEMS) return bad(`Only ${BULK_MAX_ITEMS} items can be added at once`);
    seen.add(key);
    items.push({ name, price });
  });
  return { items, problems };
}
