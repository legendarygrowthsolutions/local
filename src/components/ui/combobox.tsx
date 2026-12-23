"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ComboOption {
  value: string;
  label: string;
  /** Second line under the label (an area, a price). */
  hint?: string;
  /** Shown at the right edge (a distance). */
  meta?: string;
}

/** `value`, a little later: typing doesn't re-filter on every keystroke. */
function useDebounced<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const GAP = 6;
const EDGE = 8;

/**
 * A dropdown drawn by us (never the browser's own select): a button that opens a list under it, with a
 * debounced search box. Arrow keys move, Enter picks, Escape closes.
 *
 * The list is a popover: it sits in the browser's top layer, so a scrolling table, a card with clipped
 * corners or a sheet can't cut it off. It opens upward when there is no room below.
 */
export function Combobox({
  id,
  value,
  onChange,
  options,
  searchable = true,
  disabled = false,
  bare = false,
  placeholder = "Choose",
  searchPlaceholder = "Search",
  emptyText = "Nothing matches",
  label,
  className,
  triggerClassName,
  triggerLabel,
  title,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboOption[];
  searchable?: boolean;
  disabled?: boolean;
  /** No wrapper box of its own: the button is laid out by its parent, sized by `triggerClassName` (see Select). */
  bare?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Accessible name for the list. */
  label: string;
  className?: string;
  /** Overrides the button's size and look (height, width, radius, text). */
  triggerClassName?: string;
  /** Names the button itself, for a dropdown with no visible label beside it. */
  triggerLabel?: string;
  title?: string;
}) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const settled = useDebounced(query, 180);

  const words = norm(settled).split(" ").filter(Boolean);
  const shown = words.length ? options.filter((o) => words.every((w) => norm(`${o.label} ${o.hint ?? ""}`).includes(w))) : options;
  const selected = options.find((o) => o.value === value);
  const at = Math.min(active, Math.max(0, shown.length - 1));

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (o: ComboOption | undefined) => {
    if (!o) return;
    onChange(o.value);
    close();
    trigger.current?.focus();
  };

  // Close on a tap outside.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  // Put the list in the top layer and pin it to the button.
  useLayoutEffect(() => {
    const el = panel.current;
    const btn = trigger.current;
    if (!open || !el || !btn) return;
    if (el.showPopover && !el.matches(":popover-open")) el.showPopover();
    const place = () => {
      const r = btn.getBoundingClientRect();
      // At least wide enough for a full option name ("Food Court 1 (Food & drinks)"), never wider than the screen.
      const width = Math.min(Math.max(r.width, 288), window.innerWidth - EDGE * 2);
      const below = window.innerHeight - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const up = below < Math.min(el.scrollHeight, 240) && above > below;
      el.style.width = `${width}px`;
      el.style.left = `${Math.max(EDGE, Math.min(r.left, window.innerWidth - width - EDGE))}px`;
      el.style.maxHeight = `${Math.max(120, up ? above : below)}px`;
      el.style.top = up ? "auto" : `${r.bottom + GAP}px`;
      el.style.bottom = up ? `${window.innerHeight - r.top + GAP}px` : "auto";
    };
    // Re-pin every frame while open: the button moves with page scroll, a sheet sliding in, or a resize.
    let frame = requestAnimationFrame(function follow() {
      place();
      frame = requestAnimationFrame(follow);
    });
    place();
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Keep the highlighted row in view while moving with the keyboard, and on opening.
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, at, settled]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(at + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(at - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(shown[at]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // close the list, not the sheet around it
      close();
      trigger.current?.focus();
    }
  };

  return (
    <div ref={root} className={bare ? "contents" : cn("relative", className)} onKeyDown={onKey}>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={triggerLabel}
        title={title}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        className={cn(
          "h-12 items-center justify-between gap-2 rounded-xl border border-line-strong bg-surface px-3.5 text-left text-[15px] outline-none transition-[border-color,box-shadow] disabled:cursor-not-allowed disabled:opacity-60",
          // Like a native select, a bare one is as wide as its text unless its classes say otherwise.
          bare ? "inline-flex max-w-full" : "flex w-full",
          triggerClassName,
          open ? "border-brand shadow-[0_0_0_3px_var(--color-tint)]" : "hover:border-ink/30 focus-visible:border-brand focus-visible:shadow-[0_0_0_3px_var(--color-tint)]",
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selected && "opacity-60")}>
          {selected ? selected.label : placeholder}
          {selected?.hint && <span className="opacity-60"> · {selected.hint}</span>}
        </span>
        <ChevronDown className={cn("size-4 flex-none opacity-60 transition-transform", open && "rotate-180")} aria-hidden />
      </button>

      {open && (
        // A click on a row must not reach a <label> around the field: that would press the button again and reopen the list.
        <div
          ref={panel}
          popover="manual"
          data-combobox-list
          data-vaul-no-drag
          onClick={(e) => e.preventDefault()}
          className="fixed inset-auto z-50 m-0 flex flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface p-0 text-left text-[15px] font-normal text-ink shadow-lift"
        >
          {searchable && (
            <div className="flex flex-none items-center gap-2 border-b border-line px-3.5">
              <Search className="size-4 flex-none text-muted" aria-hidden />
              <input
                // Typing to filter is for keyboards: on a touch screen focusing it would open the on-screen keyboard over the list.
                autoFocus={window.matchMedia("(pointer: fine)").matches}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                aria-controls={listId}
                autoComplete="off"
                enterKeyHint="search"
                className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle"
              />
            </div>
          )}
          {/* flex-auto, not flex-1: the panel has a max height but no height, and there Safari gives a zero basis no room at all (an empty list). */}
          <ul ref={list} id={listId} role="listbox" aria-label={label} className="min-h-0 flex-auto overflow-y-auto overscroll-contain p-1.5">
            {shown.map((o, i) => {
              const on = o.value === value;
              return (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={on}
                  data-active={i === at}
                  onPointerMove={() => i !== at && setActive(i)}
                  onClick={() => pick(o)}
                  className={cn("flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5", i === at && "bg-field")}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[15px]", on && "font-semibold")}>{o.label}</span>
                    {o.hint && <span className="block truncate text-[13px] text-muted">{o.hint}</span>}
                  </span>
                  {o.meta && <span className="flex-none text-[13px] tabular-nums text-muted">{o.meta}</span>}
                  {on && <Check className="size-4 flex-none text-brand" aria-hidden />}
                </li>
              );
            })}
            {!shown.length && <li className="px-3 py-6 text-center text-sm text-muted">{emptyText}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
