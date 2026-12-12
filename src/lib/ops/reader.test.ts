import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BurstDetector, classifyRead, type FieldHandle, type KeyVerdict } from "./reader";

/** A stand-in for a focused text input: typing appends unless the key was swallowed. */
function fakeInput(initial = "") {
  let value = initial;
  const handle: FieldHandle = { getValue: () => value, setValue: (v) => void (value = v) };
  return { handle, get value() { return value; }, land(ch: string) { value += ch; } };
}

describe("BurstDetector", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  /** Press keys `gapMs` apart, the way the browser would: keydown first, then the character lands in the field. */
  function press(d: BurstDetector, keys: string[], gapMs: number, input?: ReturnType<typeof fakeInput>) {
    const out: KeyVerdict[] = [];
    for (const key of keys) {
      vi.advanceTimersByTime(gapMs);
      const v = d.key({ key, time: Date.now(), field: input?.handle ?? null });
      if (!v.swallow && key.length === 1) input?.land(key);
      out.push(v);
    }
    return out;
  }
  const typed = (s: string) => [...s.split(""), "Enter"];

  it("treats a fast run ending in Enter as a read and swallows the Enter", () => {
    const d = new BurstDetector();
    const out = press(d, typed("04A1B2C3"), 8);
    expect(out.at(-1)).toEqual({ swallow: true, read: "04A1B2C3" });
    expect(out.slice(0, -1).every((v) => !v.swallow && v.read === null)).toBe(true);
  });

  it("leaves human typing alone, Enter included", () => {
    const d = new BurstDetector();
    const input = fakeInput();
    const out = press(d, typed("LCLAB12CD"), 140, input);
    expect(out.every((v) => !v.swallow && v.read === null)).toBe(true);
    expect(input.value).toBe("LCLAB12CD");
  });

  it("does not read a fast run that is too short", () => {
    const d = new BurstDetector();
    expect(press(d, typed("123"), 5).at(-1)).toEqual({ swallow: false, read: null });
  });

  it("does not read when the Enter comes late", () => {
    const d = new BurstDetector();
    press(d, "12345678".split(""), 5);
    vi.advanceTimersByTime(400);
    expect(d.key({ key: "Enter", time: Date.now() })).toEqual({ swallow: false, read: null });
  });

  it("puts a focused input back to what it held before the burst", () => {
    const d = new BurstDetector();
    const input = fakeInput();
    press(d, ["2", "5", "0"], 300, input); // the operator typed an amount
    expect(input.value).toBe("250");
    vi.advanceTimersByTime(900);
    const out = press(d, typed("0412345678"), 6, input); // then a card was tapped
    expect(out.at(-1)?.read).toBe("0412345678");
    expect(input.value).toBe("250");
  });

  it("restores an empty focused input too", () => {
    const d = new BurstDetector();
    const input = fakeInput("");
    press(d, typed("ABCD1234"), 10, input);
    expect(input.value).toBe("");
  });

  it("only takes the fast tail when a burst follows a slow key", () => {
    const d = new BurstDetector();
    const input = fakeInput();
    press(d, ["9"], 200, input);
    vi.advanceTimersByTime(200);
    const out = press(d, typed("7788AABB"), 4, input);
    expect(out.at(-1)?.read).toBe("7788AABB");
    expect(input.value).toBe("9");
  });

  it("ignores Shift inside a burst (capitals and the colon of LOCAL:)", () => {
    const d = new BurstDetector();
    const out = press(d, ["Shift", "L", "O", "C", "A", "L", "Shift", ":", "L", "C", "L", "A", "B", "1", "2", "C", "D", "Enter"], 3);
    expect(out.at(-1)?.read).toBe("LOCAL:LCLAB12CD");
  });

  it("breaks the run on a shortcut or an editing key", () => {
    const d = new BurstDetector();
    press(d, ["1", "2", "3", "4"], 5);
    vi.advanceTimersByTime(5);
    d.key({ key: "Backspace", time: Date.now() });
    vi.advanceTimersByTime(5);
    expect(d.key({ key: "Enter", time: Date.now() }).read).toBeNull();
    press(d, ["1", "2", "3"], 5);
    vi.advanceTimersByTime(5);
    d.key({ key: "v", time: Date.now(), ctrlKey: true });
    vi.advanceTimersByTime(5);
    expect(d.key({ key: "Enter", time: Date.now() }).read).toBeNull();
  });

  it("reads two cards in a row", () => {
    const d = new BurstDetector();
    expect(press(d, typed("AAAA1111"), 5).at(-1)?.read).toBe("AAAA1111");
    vi.advanceTimersByTime(700);
    expect(press(d, typed("BBBB2222"), 5).at(-1)?.read).toBe("BBBB2222");
  });
});

describe("classifyRead", () => {
  it("recognises booking codes as tickets", () => {
    expect(classifyRead("LOCAL:LCLAB12CD")).toMatchObject({ kind: "ticket", code: "LCLAB12CD" });
    expect(classifyRead(" lclab12cd ")).toMatchObject({ kind: "ticket", code: "LCLAB12CD" });
  });
  it("treats everything else as a card and normalises it", () => {
    expect(classifyRead("04:a1:b2:c3")).toMatchObject({ kind: "card", uid: "04A1B2C3" });
    expect(classifyRead("0012345678")).toMatchObject({ kind: "card", uid: "0012345678" });
    expect(classifyRead("LCLAB12CDE")).toMatchObject({ kind: "card" }); // one character too long for a booking code
  });
  it("rejects reads that can't be a card", () => {
    expect(classifyRead("ab")).toBeNull();
    expect(classifyRead("x".repeat(40))).toBeNull();
  });
});
