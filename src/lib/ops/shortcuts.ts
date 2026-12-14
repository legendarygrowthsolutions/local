/**
 * Keyboard shortcuts for the ops portal, without a DOM (the hook in use-shortcuts.tsx adapts real events).
 *
 * The card reader and the QR scanner are keyboards too: a tap "types" the card number and presses Enter.
 * The reader hook swallows that final Enter, but every character before it arrives as an ordinary key.
 * So a bare letter or digit shortcut must not fire the moment it is pressed: `PrintableGate` holds it
 * for `HOLD_MS` and drops it if another key follows that fast (a person can't, a reader always does).
 * Keys a reader never sends (Escape, arrows, Alt+digit, a person's Enter) fire at once.
 */

/** Just over the reader's 50 ms gap between characters. */
export const HOLD_MS = 70;

export interface KeyLike {
  key: string;
  code?: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/** Keys that neither add text nor mean anything alone (a reader sends Shift for capitals). */
const TRANSPARENT = new Set(["Shift", "CapsLock", "Control", "Alt", "AltGraph", "Meta", "Unidentified", "Process", "Dead", "Fn", "OS"]);
export const isTransparent = (key: string) => TRANSPARENT.has(key);

/** Named keys that can be bound. Anything else that isn't a single character is left to the browser. */
const NAMED = new Set(["Enter", "Escape", "Delete", "Backspace", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/**
 * The name a binding uses for this key: "a", "1", "+", "/", "?", "Enter", "Escape", "Alt+3", "Mod+Enter".
 * Letters are lower case whatever Shift says. Null for keys and chords that belong to the browser
 * (Ctrl/Cmd+anything but Enter, Alt+anything but a digit, F-keys).
 */
export function comboOf(e: KeyLike): string | null {
  if (isTransparent(e.key)) return null;
  if (e.ctrlKey || e.metaKey) return e.key === "Enter" && !e.altKey ? "Mod+Enter" : null;
  if (e.altKey) {
    // macOS Option+1 types "¡", so the physical key decides.
    const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code ?? "");
    return m ? `Alt+${m[1]}` : null;
  }
  if (e.key.length === 1) {
    if (e.key === "=") return "+"; // the unshifted plus key
    return e.key.toLowerCase();
  }
  return NAMED.has(e.key) ? e.key : null;
}

/** A single character: could be the start of a reader burst, so it goes through the gate. */
export const isPrintable = (combo: string) => combo.length === 1;

type Timer = unknown;

/**
 * Holds bare printable shortcuts until it is clear a person pressed them.
 * Feed it every key (bound or not, in a field or not). A printable key with `fire` runs `fire` after
 * `HOLD_MS` unless any other key arrives within `HOLD_MS`; after that, the rest of the burst is ignored.
 */
export class PrintableGate {
  private last = -Infinity;
  private lastPrintable = false;
  private timer: Timer | null = null;

  constructor(
    private readonly schedule: (fn: () => void, ms: number) => Timer = (fn, ms) => setTimeout(fn, ms),
    private readonly cancel: (t: Timer) => void = (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    private readonly holdMs = HOLD_MS,
  ) {}

  key(time: number, printable: boolean, fire?: () => void) {
    const quick = time - this.last <= this.holdMs;
    const burst = quick && this.lastPrintable;
    this.last = time;
    if (quick && this.timer !== null) {
      this.cancel(this.timer);
      this.timer = null;
    }
    this.lastPrintable = printable;
    if (!printable || !fire || burst) return;
    this.timer = this.schedule(() => {
      this.timer = null;
      fire();
    }, this.holdMs);
  }

  dispose() {
    if (this.timer !== null) this.cancel(this.timer);
    this.timer = null;
  }
}

/** How a key is written on a hint: "Enter", "Esc", "⌥1" (Mac) / "Alt+1", "A". */
export function keyLabel(combo: string, mac: boolean): string {
  const alt = /^Alt\+(\d)$/.exec(combo);
  if (alt) return mac ? `⌥${alt[1]}` : `Alt+${alt[1]}`;
  if (combo === "Mod+Enter") return mac ? "⌘Enter" : "Ctrl+Enter";
  const named: Record<string, string> = { Escape: "Esc", Delete: "Del", Backspace: "⌫", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", PageUp: "PgUp", PageDown: "PgDn" };
  return named[combo] ?? (combo.length === 1 ? combo.toUpperCase() : combo);
}
