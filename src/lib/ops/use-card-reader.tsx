"use client";

import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { BurstDetector, classifyRead, type FieldHandle } from "./reader";

/**
 * Routes reads from the USB card reader / handheld QR scanner to whichever screen is waiting.
 *
 * `<CardReaderProvider>` owns the one document-level key listener (capture phase, so the read's Enter
 * never reaches a form or a focused button). Screens say what they are waiting for with
 * `useCardReader({ card, ticket })`; the most recently mounted, enabled listener that handles that
 * kind of read gets it. A listener with `block` swallows the kinds it doesn't handle (a pay step
 * mustn't be left because someone waved a ticket). If nobody takes it, the provider's `fallback`
 * runs: Card lookup for a card, the guest view for a ticket.
 */
export interface ReadHandlers {
  card?: (uid: string) => void;
  ticket?: (code: string) => void;
  /** Reads this listener doesn't handle stop here instead of falling through. */
  block?: boolean;
  /** Called for a read swallowed by `block`. */
  onBlocked?: (kind: "card" | "ticket") => void;
  enabled?: boolean;
  /** Higher wins over mount order (a "Tap card" prompt outranks the screen it sits in). Default 0. */
  priority?: number;
}

type Entry = { current: ReadHandlers };
const Ctx = createContext<{ add(e: Entry): () => void; dispatch(raw: string): void } | null>(null);

const TEXT_INPUTS = new Set(["text", "search", "tel", "url", "email", "number", "password", ""]);

/** The focused text field as the detector sees it. Uses the native setter so React-controlled inputs take the restore. */
function focusedField(): FieldHandle | null {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement && TEXT_INPUTS.has(el.type)) {
    return {
      getValue: () => el.value,
      setValue: (v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      },
    };
  }
  if (el instanceof HTMLTextAreaElement) {
    return {
      getValue: () => el.value,
      setValue: (v) => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      },
    };
  }
  if (el instanceof HTMLSelectElement) {
    // Type-ahead: a read's characters would otherwise pick another option (e.g. silently switch booth).
    return {
      getValue: () => el.value,
      setValue: (v) => {
        if (el.value === v) return;
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(el, v);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
    };
  }
  return null;
}

export function CardReaderProvider({ fallback, onUnreadable, children }: { fallback: ReadHandlers; onUnreadable?: (raw: string) => void; children: React.ReactNode }) {
  const entries = useRef<Entry[]>([]);
  const fallbackRef = useRef(fallback);
  const unreadableRef = useRef(onUnreadable);
  useEffect(() => {
    fallbackRef.current = fallback;
    unreadableRef.current = onUnreadable;
  });

  const api = useMemo(() => {
    const dispatch = (raw: string) => {
      const read = classifyRead(raw);
      if (!read) return unreadableRef.current?.(raw);
      const stack = [...entries.current].reverse().map((e) => e.current).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
      for (const h of [...stack, fallbackRef.current]) {
        if (h.enabled === false) continue;
        if (read.kind === "card" && h.card) return h.card(read.uid);
        if (read.kind === "ticket" && h.ticket) return h.ticket(read.code);
        if (h.block) return h.onBlocked?.(read.kind);
      }
    };
    return {
      add(e: Entry) {
        entries.current.push(e);
        return () => {
          entries.current = entries.current.filter((x) => x !== e);
        };
      },
      dispatch,
    };
  }, []);

  useEffect(() => {
    const detector = new BurstDetector();
    const onKey = (e: KeyboardEvent) => {
      // A held key repeats fast enough to look like a reader; a reader never sends repeats.
      if (e.isComposing || e.repeat) return;
      const verdict = detector.key({ key: e.key, time: e.timeStamp, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, field: focusedField() });
      if (!verdict.swallow) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (verdict.read !== null) api.dispatch(verdict.read);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [api]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** Wait for reads while this component is mounted. Handlers may change every render; the latest are used. */
export function useCardReader(handlers: ReadHandlers) {
  const ctx = useContext(Ctx);
  const entry = useRef<Entry>({ current: handlers });
  useEffect(() => {
    entry.current.current = handlers;
  });
  useEffect(() => ctx?.add(entry.current), [ctx]);
}

/** Feed a value as if the reader had produced it (manual entry, camera). */
export function useDispatchRead() {
  const ctx = useContext(Ctx);
  return ctx?.dispatch ?? (() => {});
}
