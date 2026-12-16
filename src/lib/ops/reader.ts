import { normaliseCardUid } from "@/contracts/festival";
import { bookingCodeOf } from "./lookup";

/**
 * Card / ticket reads from a USB reader or handheld QR scanner in keyboard mode.
 *
 * The device "types" the value and presses Enter, far faster than a person can. `BurstDetector`
 * is fed every keydown (key, time, and the text field that has focus, if any) and decides:
 *  - a run of at least `minChars` characters, each within `maxGapMs` of the one before, ending in
 *    Enter within the same gap, is a READ. The Enter is swallowed (so it can't submit a form or press
 *    a focused button) and the focused field is put back to what it held before the run started.
 *  - anything slower is a person typing and is left completely alone.
 * Characters are never blocked while a run is in progress (we can't know yet that it is one); the
 * field is restored when the Enter proves it. No DOM in here: the hook adapts real events to this.
 */

/** The text field that had focus, reduced to what the detector needs. */
export interface FieldHandle {
  getValue(): string;
  setValue(value: string): void;
}

export interface KeyInput {
  key: string;
  /** Milliseconds, any monotonic-enough clock (event.timeStamp or Date.now()). */
  time: number;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  field?: FieldHandle | null;
}

export interface KeyVerdict {
  /** Call preventDefault + stopPropagation on this key. */
  swallow: boolean;
  /** The raw text of a completed read, else null. */
  read: string | null;
}

export interface BurstOptions {
  maxGapMs?: number;
  minChars?: number;
}

const PASS: KeyVerdict = { swallow: false, read: null };
/** Keys a reader sends between characters (Shift for capitals and ":") that neither add text nor break a run. */
const TRANSPARENT = new Set(["Shift", "CapsLock", "Control", "Alt", "AltGraph", "Meta", "Unidentified", "Process", "Dead"]);

export class BurstDetector {
  private chars = "";
  private last = 0;
  private field: FieldHandle | null = null;
  private before = "";
  private readonly maxGap: number;
  private readonly minChars: number;

  constructor(opts: BurstOptions = {}) {
    this.maxGap = opts.maxGapMs ?? 50;
    this.minChars = opts.minChars ?? 4;
  }

  reset() {
    this.chars = "";
    this.field = null;
    this.before = "";
  }

  key(e: KeyInput): KeyVerdict {
    if (TRANSPARENT.has(e.key)) return PASS;
    const fast = this.chars.length > 0 && e.time - this.last <= this.maxGap;

    if (e.key === "Enter") {
      const isRead = fast && this.chars.length >= this.minChars;
      const read = isRead ? this.chars : null;
      if (isRead && this.field) this.field.setValue(this.before);
      this.reset();
      return isRead ? { swallow: true, read } : PASS;
    }

    // Shortcuts and non-text keys (Backspace, Tab, arrows) are never part of a read.
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) {
      this.reset();
      return PASS;
    }

    if (!fast) {
      // First character of a possible run: remember the field as it is now (keydown fires before the character lands).
      this.reset();
      this.field = e.field ?? null;
      this.before = this.field ? this.field.getValue() : "";
    }
    this.chars += e.key;
    this.last = e.time;
    return PASS;
  }
}

export type ReaderRead = { kind: "ticket"; code: string; raw: string } | { kind: "card"; uid: string; raw: string };

/**
 * A booking ID in any form the shared reading takes (`LOCAL:LCLXXXXXX`, `LCLXXXXXX`, `bk-LCLXXXXXX`, a link to a
 * booking page; see lib/ops/lookup.ts) is a ticket; anything else that normalises to 4–32 characters is a card.
 * A link to anything else (some other QR code) is neither: card readers never type a "/".
 * A mobile number is never a read: a reader's 10 digits are a card number (only a person types a mobile number).
 */
export function classifyRead(raw: string): ReaderRead | null {
  const text = raw.trim();
  const code = bookingCodeOf(text);
  if (code) return { kind: "ticket", code, raw: text };
  if (text.includes("/")) return null;
  const uid = normaliseCardUid(text);
  if (uid.length < 4 || uid.length > 32) return null;
  return { kind: "card", uid, raw: text };
}
