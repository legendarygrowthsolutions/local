"use client";

import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { BoothType } from "@/contracts/festival";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export const BOOTH_WORD: Record<BoothType, string> = { gate: "Entry gate", desk: "Box office", topup: "Recharge", fnb: "Food & drinks", activity: "Event stall", billing: "Food billing" };

type Option = { id: string; name: string; type: BoothType };
/** Don't keep focus on the picker: a card read lands as typing, and must not reopen or re-pick it. */
const dropFocus = () => (document.activeElement as HTMLElement | null)?.blur();

/** Which counter this device is working: a dropdown on wide screens, a full-width sheet with large rows on phones. */
export function BoothPicker({ booths, value, disabled, onPick }: { booths: Option[]; value: string; disabled?: boolean; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const current = booths.find((b) => b.id === value);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={current ? `Counter: ${current.name}. Change` : "Choose a counter"}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="flex h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-line-strong bg-field px-3 text-left text-base font-semibold disabled:opacity-60 md:hidden"
      >
        <span className="min-w-0 truncate">{current ? `${current.name} (${BOOTH_WORD[current.type]})` : "Choose a counter"}</span>
        <ChevronDown className="size-4 shrink-0 opacity-60" aria-hidden />
      </button>
      <Sheet
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          // Closing hands focus back to the button once the sheet has slid away.
          if (!o) window.setTimeout(dropFocus, 600);
        }}
        title="Choose your counter"
      >
        <ul className="flex flex-col gap-2 pb-2">
          {booths.map((b) => {
            const on = b.id === value;
            return (
              <li key={b.id}>
                <button
                  type="button"
                  aria-current={on || undefined}
                  onClick={() => {
                    setOpen(false);
                    window.setTimeout(dropFocus, 600);
                    if (!on) onPick(b.id);
                  }}
                  className={cn("flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border-2 px-4 py-2.5 text-left", on ? "border-brand bg-tint text-brand-ink" : "border-line bg-surface active:bg-field")}
                >
                  <span className="min-w-0">
                    <span className="block text-base font-semibold leading-tight [overflow-wrap:anywhere]">{b.name}</span>
                    <span className={cn("block text-sm", !on && "text-muted")}>{BOOTH_WORD[b.type]}</span>
                  </span>
                  {on && <Check className="size-5 shrink-0" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
      <label className="hidden min-w-0 flex-1 md:block">
        <span className="sr-only">Counter</span>
        <Select
          value={value}
          disabled={disabled}
          onChange={(id) => {
            onPick(id);
            requestAnimationFrame(dropFocus);
          }}
          className="h-12 w-full rounded-xl border border-line-strong bg-field px-3 text-base font-semibold outline-none focus:border-brand"
        >
          {booths.map((b) => <option key={b.id} value={b.id}>{b.name} ({BOOTH_WORD[b.type]})</option>)}
        </Select>
      </label>
    </>
  );
}
