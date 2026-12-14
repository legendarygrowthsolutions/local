"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Keyboard, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { comboOf, isPrintable, isTransparent, keyLabel, PrintableGate } from "./shortcuts";

/**
 * Keyboard shortcuts for the ops portal.
 *
 * `<ShortcutProvider>` owns one document-level key listener (bubble phase, so the card reader's capture
 * listener has already swallowed a read's Enter). Screens bind keys with `useShortcut` (a function) or
 * `useShortcutElement` (presses a button, so its disabled / loading state is respected for free).
 * The most recently mounted binding for a key wins. `<ShortcutLayer>` (a dialog) hides every binding
 * outside it while it is open. Bare letters and digits go through `PrintableGate`, so a card tap can't
 * press them. `?` opens the list of what the current screen answers to.
 *
 * Focus rules: in a text field only Escape (leaves the field), Enter (the screen's main action, unless
 * the field is in a form), Alt+digit and Mod+Enter act; a field marked `data-shortcuts="letters"` (the
 * amount pad, which only takes digits) also lets letters through. On a button, Enter and Space are the
 * button's own.
 */

export interface ShortcutDef {
  keys: string[];
  /** Shown in the shortcut list. Unlabelled bindings still work but aren't listed. */
  label?: string;
  /** One label per key, when each key does something different (run gets the key). */
  labels?: Record<string, string>;
  run(key: string): void;
  enabled?: boolean;
  /** Listed under "Anywhere" instead of "This screen". */
  global?: boolean;
}

type Entry = { def: { current: ShortcutDef }; el?: { current: HTMLElement | null }; layer: number };

interface Api {
  add(e: Entry): () => void;
  pushLayer(id: number): () => void;
}

const Ctx = createContext<Api | null>(null);
const LayerCtx = createContext(0);

const INTERACTIVE = "button, a[href], select, summary, [role=button], [role=radio], [role=tab], [role=checkbox], [role=switch], [role=menuitem], [role=option]";
const TEXT_TYPES = new Set(["text", "search", "tel", "url", "email", "number", "password", ""]);

function isEditable(el: Element | null): el is HTMLElement {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return TEXT_TYPES.has(el.type);
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLElement && el.isContentEditable;
}

/** A button can be pressed: on the page, shown, not disabled. */
function usable(el: HTMLElement | null | undefined): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return false;
  return el.getClientRects().length > 0;
}

function entryEnabled(e: Entry) {
  if (e.def.current.enabled === false) return false;
  return e.el ? usable(e.el.current) : true;
}

/** The text of a button without its key hint. */
function textOf(el: HTMLElement) {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[data-kbd]").forEach((k) => k.remove());
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

let layerSeq = 0;

export function ShortcutProvider({ children }: { children: React.ReactNode }) {
  const entries = useRef<Entry[]>([]);
  const layers = useRef<number[]>([0]);
  const [help, setHelp] = useState<null | { screen: Row[]; anywhere: Row[] }>(null);
  const helpRef = useRef(help);
  useEffect(() => {
    helpRef.current = help;
  });

  const api = useMemo<Api>(
    () => ({
      add(e) {
        entries.current.push(e);
        return () => void (entries.current = entries.current.filter((x) => x !== e));
      },
      pushLayer(id) {
        layers.current.push(id);
        return () => void (layers.current = layers.current.filter((x) => x !== id));
      },
    }),
    [],
  );

  const top = () => layers.current[layers.current.length - 1] ?? 0;
  const find = useCallback((combo: string) => {
    const layer = top();
    for (let i = entries.current.length - 1; i >= 0; i--) {
      const e = entries.current[i];
      if (e.layer !== layer || !e.def.current.keys.includes(combo)) continue;
      if (entryEnabled(e)) return e;
    }
    return null;
  }, []);
  const fire = useCallback((e: Entry, key: string) => (e.el ? e.el.current?.click() : e.def.current.run(key)), []);

  const openHelp = useCallback(() => {
    const layer = top();
    const seen = new Set<string>();
    const screen: Row[] = [];
    const anywhere: Row[] = [];
    for (let i = entries.current.length - 1; i >= 0; i--) {
      const e = entries.current[i];
      if (e.layer !== layer || !entryEnabled(e)) continue;
      const keys = e.def.current.keys.filter((k) => !seen.has(k));
      if (!keys.length) continue;
      keys.forEach((k) => seen.add(k));
      const per = e.def.current.labels;
      if (per) {
        // Listed in reverse and flipped at the end, so push these backwards too.
        for (const k of [...keys].reverse()) if (per[k]) (e.def.current.global ? anywhere : screen).push({ keys: [k], label: per[k] });
        continue;
      }
      const label = e.def.current.label ?? (e.el?.current ? textOf(e.el.current) : "");
      if (!label) continue;
      (e.def.current.global ? anywhere : screen).push({ keys, label });
    }
    setHelp({ screen: screen.reverse(), anywhere: anywhere.reverse() });
  }, []);

  useEffect(() => {
    const gate = new PrintableGate();
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || isTransparent(e.key)) return;
      const combo = comboOf(e);
      const printable = !!combo && isPrintable(combo);
      // A held key repeats; the gate still has to see it so a burst can't sneak past.
      if (e.repeat) return void gate.key(e.timeStamp, printable);

      if (helpRef.current) {
        if (combo === "Escape" || combo === "?") {
          e.preventDefault();
          setHelp(null);
        }
        return void gate.key(e.timeStamp, printable);
      }
      if (!combo || e.defaultPrevented) return void gate.key(e.timeStamp, printable);

      const target = e.target instanceof Element ? e.target : null;
      const editable = isEditable(target);

      if (combo === "Escape" && editable) {
        // First Escape leaves the field (so letters work again); the next one is the screen's "back".
        e.preventDefault();
        target.blur();
        return void gate.key(e.timeStamp, false);
      }
      if (combo === "Enter" && (target?.closest(INTERACTIVE) || target?.closest("form") || target instanceof HTMLTextAreaElement)) return void gate.key(e.timeStamp, false);
      // Backspace, Delete, arrows and Home/End edit the text in a field.
      if (editable && !printable && !/^(?:Enter|Mod\+Enter|Alt\+\d)$/.test(combo)) return void gate.key(e.timeStamp, false);
      if (printable && editable && !(target.closest("[data-shortcuts=letters]") && /^[a-z?]$/.test(combo))) return void gate.key(e.timeStamp, true);
      // Space and Enter on a focused button stay the button's own (Space never reaches here bound).

      const key = combo === "Mod+Enter" ? "Enter" : combo;
      if (printable) {
        if (key === "?") {
          e.preventDefault();
          return void gate.key(e.timeStamp, true, openHelp);
        }
        const hit = find(key);
        if (hit) e.preventDefault();
        // Look again when it fires: 70 ms later the screen may have moved on.
        return void gate.key(e.timeStamp, true, hit ? () => { const now = find(key); if (now) fire(now, key); } : undefined);
      }
      gate.key(e.timeStamp, false);
      // Ctrl/⌘+Enter: its own binding if there is one (a text box where Enter is a new line), else the screen's Enter.
      const hit = (combo === "Mod+Enter" && find(combo)) || find(key);
      if (!hit) return;
      e.preventDefault();
      fire(hit, key);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      gate.dispose();
    };
  }, [find, fire, openHelp]);

  return (
    <Ctx.Provider value={api}>
      <ShortcutHelpCtx.Provider value={openHelp}>
        {children}
        {help && <HelpDialog rows={help} onClose={() => setHelp(null)} />}
      </ShortcutHelpCtx.Provider>
    </Ctx.Provider>
  );
}

const ShortcutHelpCtx = createContext<() => void>(() => {});
/** Opens the shortcut list (for a header button). */
export const useOpenShortcutHelp = () => useContext(ShortcutHelpCtx);

/** Bind keys to a function while mounted. The latest `def` is used on every press. */
export function useShortcut(def: ShortcutDef) {
  const api = useContext(Ctx);
  const layer = useContext(LayerCtx);
  const ref = useRef(def);
  useEffect(() => {
    ref.current = def;
  });
  const key = def.keys.join("|");
  useEffect(() => (key ? api?.add({ def: ref, layer }) : undefined), [api, layer, key]);
}

/** Bind keys to a button: the key presses it, only when it could be clicked. Returns the ref to attach. */
export function useShortcutElement<T extends HTMLElement>(keys: string[], label?: string) {
  const api = useContext(Ctx);
  const layer = useContext(LayerCtx);
  const el = useRef<T | null>(null);
  const def = useRef<ShortcutDef>({ keys, label, run: () => {} });
  useEffect(() => {
    def.current = { keys, label, run: () => {} };
  });
  const key = keys.join("|");
  useEffect(() => (key ? api?.add({ def, el, layer }) : undefined), [api, layer, key]);
  return el;
}

/** While mounted (a dialog), only bindings inside it answer. */
export function ShortcutLayer({ children }: { children: React.ReactNode }) {
  const api = useContext(Ctx);
  const [id] = useState(() => ++layerSeq);
  useEffect(() => api?.pushLayer(id), [api, id]);
  return <LayerCtx.Provider value={id}>{children}</LayerCtx.Provider>;
}

const noSub = () => () => {};
const macNow = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const useIsMac = () => useSyncExternalStore(noSub, macNow, () => false);

/** Shown only where there is a mouse (a keyboard is likely); hidden on touch-only tills. */
export const KEYBOARD_ONLY = "hidden [@media(hover:hover)_and_(pointer:fine)]:inline-flex";

/** A key hint inside a button. Takes the button's colour. */
export function Kbd({ k, className }: { k: string; className?: string }) {
  const mac = useIsMac();
  return (
    <kbd data-kbd aria-hidden className={cn(KEYBOARD_ONLY, "min-w-6 items-center justify-center rounded-md border border-current/30 px-1.5 font-sans text-xs font-semibold leading-5 opacity-75", className)}>
      {keyLabel(k, mac)}
    </kbd>
  );
}

type Row = { keys: string[]; label: string };

function HelpDialog({ rows, onClose }: { rows: { screen: Row[]; anywhere: Row[] }; onClose: () => void }) {
  const mac = useIsMac();
  const title = useId();
  const group = (name: string, list: Row[]) =>
    list.length > 0 && (
      <section>
        <h3 className="mb-1 text-xs font-medium text-muted">{name}</h3>
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {list.map((r) => (
            <li key={r.keys.join() + r.label} className="flex items-center justify-between gap-3 px-3 py-2 text-base">
              <span className="min-w-0 [overflow-wrap:anywhere]">{r.label}</span>
              <span className="flex shrink-0 gap-1">
                {r.keys.map((k) => <kbd key={k} className="min-w-7 rounded-md border border-line-strong bg-field px-1.5 text-center font-sans text-sm font-semibold">{keyLabel(k, mac)}</kbd>)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={title} className="fixed inset-0 z-[80] flex items-end justify-center bg-plum/60 p-3 sm:items-center" onClick={onClose}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-[28px] bg-surface p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <Keyboard className="size-7 shrink-0 text-brand" aria-hidden />
          <h2 id={title} className="flex-1 font-display text-2xl font-medium">Keyboard shortcuts</h2>
          <button type="button" autoFocus onClick={onClose} aria-label="Close" className="grid size-11 place-items-center rounded-full hover:bg-field"><X className="size-5" /></button>
        </div>
        {group("This screen", rows.screen)}
        {group("Anywhere", [...rows.anywhere, { keys: ["?"], label: "Show this list" }, { keys: ["Escape"], label: "Leave a text field, then go back or cancel" }, { keys: ["Tab"], label: "Move between buttons; arrows move within a group" }])}
        <p className="text-sm text-muted">Letter and number keys don&apos;t work while you are typing in a box: press Esc first. Card and ticket scanners never trigger shortcuts.</p>
      </div>
    </div>
  );
}

/**
 * Arrow keys between the buttons of a group (a menu grid, payment methods, tabs), by where they sit
 * on screen, so a grid of 30 items isn't 30 Tab presses. Put it on the group's onKeyDown.
 */
export function roveArrows(e: React.KeyboardEvent<HTMLElement>) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const dir = e.key;
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(dir)) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), [role=radio]:not([aria-disabled=true]), [role=tab]")].filter((el) => el.getClientRects().length > 0);
  const cur = items.findIndex((el) => el === document.activeElement);
  if (cur < 0 || items.length < 2) return;
  let next: HTMLElement | undefined;
  if (dir === "Home") next = items[0];
  else if (dir === "End") next = items[items.length - 1];
  else {
    const a = items[cur].getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best = Infinity;
    for (const el of items) {
      if (el === items[cur]) continue;
      const b = el.getBoundingClientRect();
      const dx = b.left + b.width / 2 - ax;
      const dy = b.top + b.height / 2 - ay;
      const ok = dir === "ArrowRight" ? dx > 1 && Math.abs(dy) < a.height / 2 : dir === "ArrowLeft" ? dx < -1 && Math.abs(dy) < a.height / 2 : dir === "ArrowDown" ? dy > 1 : dy < -1;
      if (!ok) continue;
      // Along the arrow first, then the smallest sideways drift.
      const score = dir === "ArrowLeft" || dir === "ArrowRight" ? Math.abs(dx) : Math.abs(dy) * 4 + Math.abs(dx);
      if (score < best) {
        best = score;
        next = el;
      }
    }
    // Left/right past the end of a row wraps to the next / previous item in reading order.
    if (!next && (dir === "ArrowRight" || dir === "ArrowLeft")) next = items[cur + (dir === "ArrowRight" ? 1 : -1)];
  }
  if (!next) return;
  e.preventDefault();
  next.focus();
}
