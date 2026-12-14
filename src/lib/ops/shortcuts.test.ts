import { describe, expect, it } from "vitest";
import { comboOf, keyLabel, PrintableGate } from "./shortcuts";

/** A gate on a fake clock: `run(ms)` moves time on and fires whatever is due. */
function fakeGate() {
  let now = 0;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const gate = new PrintableGate(
    (fn, ms) => {
      const t = { at: now + ms, fn, dead: false };
      timers.push(t);
      return t;
    },
    (t) => void ((t as { dead: boolean }).dead = true),
  );
  const run = (ms: number) => {
    now += ms;
    for (const t of timers) {
      if (t.dead || t.at > now) continue;
      t.dead = true;
      t.fn();
    }
  };
  return { gate, run, get now() { return now; } };
}

describe("PrintableGate", () => {
  it("fires a lone key a person pressed, after the hold", () => {
    const g = fakeGate();
    const fired: string[] = [];
    g.gate.key(g.now, true, () => fired.push("1"));
    g.run(30);
    expect(fired).toEqual([]);
    g.run(50);
    expect(fired).toEqual(["1"]);
  });

  it("drops every key of a reader burst (characters 5–20 ms apart)", () => {
    const g = fakeGate();
    const fired: string[] = [];
    for (const ch of "04A3B2C1") {
      g.gate.key(g.now, true, () => fired.push(ch));
      g.run(12);
    }
    g.run(500);
    expect(fired).toEqual([]);
  });

  it("works again once the burst is over", () => {
    const g = fakeGate();
    const fired: string[] = [];
    for (const ch of "LCL7Q2KX") {
      g.gate.key(g.now, true, () => fired.push(ch));
      g.run(8);
    }
    g.run(400);
    g.gate.key(g.now, true, () => fired.push("2"));
    g.run(100);
    expect(fired).toEqual(["2"]);
  });

  it("keeps two keys a person typed in a row", () => {
    const g = fakeGate();
    const fired: string[] = [];
    g.gate.key(g.now, true, () => fired.push("1"));
    g.run(150);
    g.gate.key(g.now, true, () => fired.push("2"));
    g.run(150);
    expect(fired).toEqual(["1", "2"]);
  });

  it("drops a held key when any other key follows at once", () => {
    const g = fakeGate();
    const fired: string[] = [];
    g.gate.key(g.now, true, () => fired.push("c"));
    g.run(10);
    g.gate.key(g.now, false);
    g.run(200);
    expect(fired).toEqual([]);
  });

  it("an unbound character still counts as the start of a burst", () => {
    const g = fakeGate();
    const fired: string[] = [];
    g.gate.key(g.now, true); // "0", nothing bound to it
    g.run(10);
    g.gate.key(g.now, true, () => fired.push("4"));
    g.run(200);
    expect(fired).toEqual([]);
  });
});

describe("comboOf", () => {
  it("names keys the way bindings do", () => {
    expect(comboOf({ key: "A" })).toBe("a");
    expect(comboOf({ key: "1" })).toBe("1");
    expect(comboOf({ key: "=" })).toBe("+");
    expect(comboOf({ key: "?" })).toBe("?");
    expect(comboOf({ key: "Enter" })).toBe("Enter");
    expect(comboOf({ key: "Escape" })).toBe("Escape");
    expect(comboOf({ key: "Enter", metaKey: true })).toBe("Mod+Enter");
    expect(comboOf({ key: "Enter", ctrlKey: true })).toBe("Mod+Enter");
  });

  it("reads Alt+digit from the physical key (macOS types ¡ for Option+1)", () => {
    expect(comboOf({ key: "¡", code: "Digit1", altKey: true })).toBe("Alt+1");
    expect(comboOf({ key: "3", code: "Numpad3", altKey: true })).toBe("Alt+3");
  });

  it("leaves the browser's own chords and keys alone", () => {
    expect(comboOf({ key: "r", ctrlKey: true })).toBeNull();
    expect(comboOf({ key: "1", metaKey: true })).toBeNull();
    expect(comboOf({ key: "d", code: "KeyD", altKey: true })).toBeNull();
    expect(comboOf({ key: "F5" })).toBeNull();
    expect(comboOf({ key: "Tab" })).toBeNull();
    expect(comboOf({ key: "Shift" })).toBeNull();
  });
});

describe("keyLabel", () => {
  it("writes keys for the platform", () => {
    expect(keyLabel("Alt+2", true)).toBe("⌥2");
    expect(keyLabel("Alt+2", false)).toBe("Alt+2");
    expect(keyLabel("Escape", false)).toBe("Esc");
    expect(keyLabel("c", false)).toBe("C");
  });
});
