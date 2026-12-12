"use client";

import { useEffect, useId, useRef, useState } from "react";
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

/**
 * A dropdown drawn by us (never the browser's own select): a button that opens a list under it,
 * with a search box when `searchable`. Search is debounced. Arrow keys move, Enter picks, Escape closes.
 */
export function Combobox({
  id,
  value,
  onChange,
  options,
  searchable = false,
  placeholder = "Choose",
  searchPlaceholder = "Search",
  emptyText = "Nothing matches",
  label,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboOption[];
  searchable?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Accessible name for the list. */
  label: string;
  className?: string;
}) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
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
    }
  };

  return (
    <div ref={root} className={cn("relative", className)} onKeyDown={onKey}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => (open ? close() : show())}
        className={cn(
          "flex h-12 w-full items-center justify-between gap-2 rounded-xl border bg-surface px-3.5 text-left text-[15px] outline-none transition-[border-color,box-shadow]",
          open ? "border-brand shadow-[0_0_0_3px_var(--color-tint)]" : "border-line-strong hover:border-ink/30 focus-visible:border-brand focus-visible:shadow-[0_0_0_3px_var(--color-tint)]",
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-muted")}>
          {selected ? selected.label : placeholder}
          {selected?.hint && <span className="text-muted"> · {selected.hint}</span>}
        </span>
        <ChevronDown className={cn("size-4 flex-none text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>

      {open && (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-20 overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[0_16px_40px_-12px_rgb(12_35_38/0.28)]">
          {searchable && (
            <div className="flex items-center gap-2 border-b border-line px-3.5">
              <Search className="size-4 flex-none text-muted" aria-hidden />
              <input
                autoFocus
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
          <ul ref={list} id={listId} role="listbox" aria-label={label} className="max-h-60 overflow-y-auto overscroll-contain p-1.5">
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
