"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Ban, ChevronDown, CircleAlert, CircleCheck, CreditCard, Delete, Keyboard, Minus, Plus, RefreshCw, TriangleAlert, WifiOff } from "lucide-react";
import type { OpsBookingView, OpsCardView, WalletMethod } from "@/contracts/festival";
import { normaliseCardUid } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { describeOpsError } from "@/lib/ops/api";
import type { CartChange } from "@/lib/ops/cart";
import { useOps } from "@/lib/ops/context";
import { LOOKUP_HINT, readQuery, type LookupQuery } from "@/lib/ops/lookup";
import { creditLine, heldCredits } from "@/lib/ops/tap";
import { SPLIT_LABEL, splitProblem, splitWords } from "@/lib/split-payment";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { Kbd, roveArrows, ShortcutLayer, useShortcut, useShortcutElement } from "@/lib/ops/use-shortcuts";
import { cn } from "@/lib/utils";
import { CameraScanButton } from "./camera-scan";

/** "₹210", "₹220.50": whole rupees stay short, anything with paise shows both digits. */
export const rupees = (n: number) => {
  const v = Math.round(n * 100) / 100;
  return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
export const clock = (iso: string | number) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

export type Tone = "ok" | "bad" | "warn";

let audio: AudioContext | null = null;
/** A short sound and vibration so the operator knows the outcome without reading. Silent where unsupported. */
export function signal(tone: Tone) {
  try {
    if ("vibrate" in navigator) navigator.vibrate(tone === "ok" ? 60 : [80, 60, 80]);
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    audio ??= new AC();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = tone === "ok" ? "sine" : "square";
    osc.frequency.value = tone === "ok" ? 880 : tone === "warn" ? 440 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + (tone === "ok" ? 0.12 : 0.3));
  } catch {
    // No sound on this device.
  }
}

const TONE: Record<Tone, { cls: string; icon: typeof CircleCheck }> = {
  ok: { cls: "bg-free text-surface", icon: CircleCheck },
  bad: { cls: "bg-danger text-surface", icon: Ban },
  warn: { cls: "bg-warn text-surface", icon: TriangleAlert },
};

/** The full-colour outcome panel: green = done, red = refused, amber = look closer. */
export function ResultPanel({ tone, title, sub, big, children }: { tone: Tone; title: string; sub?: React.ReactNode; big?: React.ReactNode; children?: React.ReactNode }) {
  const Icon = TONE[tone].icon;
  return (
    <div role="status" aria-live="assertive" className={cn("rounded-3xl p-5", TONE[tone].cls)}>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-9 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-display text-2xl font-medium leading-tight">{title}</p>
          {sub && <p className="mt-1 text-base font-medium opacity-95">{sub}</p>}
        </div>
      </div>
      {big && <p className="mt-3 text-5xl font-semibold tabular-nums">{big}</p>}
      {children && <div className="mt-4 flex flex-col gap-2">{children}</div>}
    </div>
  );
}

/**
 * A Button with a keyboard shortcut: the key presses it (only while it could be clicked) and a hint
 * shows on devices with a keyboard. `shortcut` is one key or several ("Enter", "n", "Escape").
 */
export function KeyButton({ shortcut, shortcutLabel, children, ...p }: React.ComponentProps<typeof Button> & { shortcut?: string | string[]; shortcutLabel?: string }) {
  const keys = shortcut ? [shortcut].flat() : [];
  const ref = useShortcutElement<HTMLButtonElement>(keys, shortcutLabel);
  return (
    <Button ref={ref} {...p}>
      {children}
      {keys.length > 0 && <Kbd k={keys[0]} className="ml-1" />}
    </Button>
  );
}

/** Buttons that sit on a coloured ResultPanel. */
export function PanelButton({ className, ...p }: React.ComponentProps<typeof KeyButton>) {
  return <KeyButton size="lg" variant="onDark" block className={cn("min-h-14 whitespace-normal", className)} {...p} />;
}

export function Card({ className, ...p }: React.ComponentProps<"div">) {
  return <div className={cn("rounded-[20px] border border-line bg-surface p-4", className)} {...p} />;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 text-xs font-medium text-muted">{children}</p>;
}

export const fieldCls = "h-14 w-full rounded-2xl border border-line-strong bg-surface px-4 text-lg outline-none placeholder:text-subtle focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]";

export function Field({ label, className, ...p }: { label: string } & React.ComponentProps<"input">) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-ink-2">{label}</span>
      <input className={cn(fieldCls, className)} {...p} />
    </label>
  );
}

/** A 48px-target stepper for touch. */
export function BigStepper({ value, min = 0, max, onChange, label }: { value: number; min?: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button type="button" aria-label={`One fewer ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className="grid size-12 place-items-center rounded-xl border border-line-strong bg-surface text-ink active:bg-field disabled:opacity-35">
        <Minus className="size-5" />
      </button>
      <span className="w-10 text-center text-2xl font-semibold tabular-nums" aria-live="polite">{value}</span>
      <button type="button" aria-label={`One more ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className="grid size-12 place-items-center rounded-xl border border-brand bg-tint text-brand-ink active:bg-tint-hover disabled:border-line-strong disabled:bg-surface disabled:opacity-35">
        <Plus className="size-5" />
      </button>
    </div>
  );
}

const METHOD_LABEL: Record<WalletMethod, string> = { cash: "Cash", upi: "UPI", card: "Card", split: SPLIT_LABEL, complimentary: "Complimentary" };
/** The same letter for a payment method on every screen: Cash, Upi, card (K: C is taken), X for both cash and UPI, Free. */
export const METHOD_KEY: Record<WalletMethod, string> = { cash: "c", upi: "u", card: "k", split: "x", complimentary: "f" };
export const methodLabel = (m: WalletMethod) => METHOD_LABEL[m];

/** How a payment was made. `cashPart`: with method `split`, the rupees that were cash (the rest is UPI). */
export interface Paid { method: WalletMethod; cashPart?: number | null }
/** After "Paid by": "cash", "₹100 cash + ₹50 UPI". */
export const paidWords = (p: Paid, total: number) => (p.method === "split" ? splitWords(p.cashPart, total) : methodLabel(p.method).toLowerCase());
/** After "Collect": "₹150 cash", "₹100 cash + ₹50 UPI". */
export const collectWords = (p: Paid, total: number) => (p.method === "split" ? splitWords(p.cashPart, total) : `${rupees(total)} ${methodLabel(p.method).toLowerCase()}`);

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * How the guest is paying, for every screen that takes money: one method, or cash and UPI together. For both, either
 * amount can be typed and the other follows from the total, so they always add up, also when the total changes.
 */
export function usePayment() {
  const [method, setMethod] = useState<WalletMethod>("cash");
  const [typed, setTyped] = useState<{ side: "cash" | "upi"; text: string }>({ side: "cash", text: "" });
  const cashOf = (total: number) => (typed.text === "" || Number.isNaN(Number(typed.text)) ? null : r2(typed.side === "cash" ? Number(typed.text) : total - Number(typed.text)));
  return {
    method,
    setMethod,
    typed,
    setTyped,
    cashOf,
    reset() {
      setMethod("cash");
      setTyped({ side: "cash", text: "" });
    },
    /** What still has to be filled in before `total` can be taken, or null. */
    problem: (total: number) => (method === "split" && total > 0 ? splitProblem(cashOf(total), total) : null),
    /** What to send (and to keep for the receipt). Nothing to collect: there is nothing to split. */
    paid: (total: number): { method: WalletMethod; cashPart?: number } => (method !== "split" ? { method } : total > 0 ? { method, cashPart: cashOf(total) ?? 0 } : { method: "cash" }),
  };
}
export type Payment = ReturnType<typeof usePayment>;

/** `total`: what is being collected, so the two parts of a cash + UPI payment add up to it. */
export function MethodPicker({ pay, total, allowComp, label = "Paid by" }: { pay: Payment; total: number; allowComp?: boolean; label?: string }) {
  const { method: value, setMethod: onChange } = pay;
  const methods: WalletMethod[] = ["cash", "upi", "card", "split", ...(allowComp ? (["complimentary"] as const) : [])];
  useShortcut({
    keys: methods.map((m) => METHOD_KEY[m]),
    labels: Object.fromEntries(methods.map((m) => [METHOD_KEY[m], m === "complimentary" ? "Complimentary" : `Paid by ${METHOD_LABEL[m]}`])),
    run: (k) => {
      const m = methods.find((x) => METHOD_KEY[x] === k);
      if (m) onChange(m);
    },
  });
  return (
    <div>
      <div role="radiogroup" aria-label={label} onKeyDown={roveArrows}>
        <SectionTitle>{label}</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          {methods.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={value === m}
              onClick={() => onChange(m)}
              className={cn(
                "h-14 rounded-2xl border-2 text-base font-semibold",
                m === "split" && "col-span-3",
                m === "complimentary" && "col-span-3 border-dashed",
                value === m ? (m === "complimentary" ? "border-spark bg-spark text-spark-ink" : "border-brand bg-brand text-on-brand") : m === "complimentary" ? "border-spark bg-surface text-warn" : "border-line-strong bg-surface text-ink",
              )}
            >
              {m === "complimentary" ? "Complimentary (no money taken)" : m === "split" ? "Part cash, part UPI" : METHOD_LABEL[m]}
              <Kbd k={METHOD_KEY[m]} className="ml-2 align-middle" />
            </button>
          ))}
        </div>
      </div>
      {value === "split" && <SplitAmounts pay={pay} total={total} />}
    </div>
  );
}

/** The two amounts of a cash + UPI payment. */
function SplitAmounts({ pay, total }: { pay: Payment; total: number }) {
  const { typed, setTyped } = pay;
  const cash = pay.cashOf(total);
  const shown = (side: "cash" | "upi") => {
    if (typed.side === side) return typed.text;
    const n = cash === null ? null : side === "cash" ? cash : r2(total - cash);
    return n === null || n < 0 ? "" : String(n);
  };
  const clean = (v: string) => v.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "").replace(/^(\d*)(\.\d{0,2})?.*$/, "$1$2").slice(0, 9);
  // Said only once something is typed: an empty box isn't a mistake yet (the pay button waits either way).
  const problem = typed.text !== "" ? pay.problem(total) : null;
  if (total <= 0) return <p className="mt-2 text-base text-muted">Nothing to collect yet.</p>;
  return (
    <div className="mt-2 rounded-2xl bg-field p-3">
      <div className="grid grid-cols-2 gap-2">
        {(["cash", "upi"] as const).map((side) => (
          <Field key={side} label={`${METHOD_LABEL[side]} ₹`} value={shown(side)} onChange={(e) => setTyped({ side, text: clean(e.target.value) })} inputMode="decimal" autoComplete="off" placeholder="0" autoFocus={side === "cash"} className="min-w-0 font-semibold tabular-nums" />
        ))}
      </div>
      <p role={problem ? "alert" : undefined} className={cn("mt-2 text-sm font-semibold", problem ? "text-danger" : "text-muted")}>{problem ?? `Type either one. Together they make ${rupees(total)}.`}</p>
    </div>
  );
}

/**
 * Amount entry: a real text field (so a PC keyboard works and a card read can be put back by the
 * reader hook), an on-screen keypad for touch, and quick chips.
 */
export function AmountPad({ value, onChange, chips = [100, 200, 500, 1000], label = "Amount", autoFocus }: { value: string; onChange: (v: string) => void; chips?: number[]; label?: string; autoFocus?: boolean }) {
  const clean = (v: string) => v.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 6);
  return (
    <div>
      <label className="block">
        <span className="sr-only">{label}</span>
        <div className="flex h-20 items-center rounded-2xl border-2 border-line-strong bg-surface px-4 focus-within:border-brand">
          <span className="text-4xl font-medium text-muted">₹</span>
          <input autoFocus={autoFocus} inputMode="none" autoComplete="off" data-shortcuts="letters" value={value} onChange={(e) => onChange(clean(e.target.value))} placeholder="0" className="w-full bg-transparent pl-2 text-5xl font-semibold tabular-nums outline-none placeholder:text-line-strong" />
        </div>
      </label>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {chips.map((c) => (
          <button key={c} type="button" onClick={() => onChange(String(c))} className={cn("h-12 rounded-xl border-2 text-base font-semibold", value === String(c) ? "border-brand bg-tint text-brand-ink" : "border-line-strong bg-surface")}>
            ₹{c}
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "del"].map((k) => (
          <button key={k} type="button" aria-label={k === "del" ? "Delete last digit" : k} onClick={() => onChange(k === "del" ? value.slice(0, -1) : clean(value + k))} className="grid h-14 place-items-center rounded-xl bg-field text-2xl font-semibold active:bg-line">
            {k === "del" ? <Delete className="size-6" /> : k}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * "Type card number" / "Type booking ID or mobile": the manual fallback for a read.
 * `check`: what is wrong with the text, or null; when wrong the text stays in the box with that message under it.
 */
export function ManualEntry({ label, placeholder, onSubmit, disabled, button = "Use", shortcut, check }: { label: string; placeholder: string; onSubmit: (value: string) => void; disabled?: boolean; button?: string; shortcut?: string | string[]; check?: (value: string) => string | null }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const keys = shortcut ? [shortcut].flat() : [];
  useShortcut({ keys, label, enabled: !disabled, run: () => (open ? input.current?.focus() : setOpen(true)) });
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold text-brand-ink underline-offset-4 hover:underline">
        <Keyboard className="size-5" /> {label}
        {keys.length > 0 && <Kbd k={keys[0]} />}
      </button>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!value.trim() || disabled) return;
          const wrong = check?.(value.trim()) ?? null;
          setProblem(wrong);
          if (wrong) return;
          onSubmit(value.trim());
          setValue("");
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{label}</span>
          <input
            ref={input}
            autoFocus
            onKeyDown={(e) => {
              // Escape closes the box (the reader never sends Escape, so a read can't close it).
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              setValue("");
              setProblem(null);
              setOpen(false);
            }}
            value={value}
            onChange={(e) => {
              setValue(e.target.value.toUpperCase());
              setProblem(null);
            }}
            placeholder={placeholder} autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-invalid={!!problem} className={cn(fieldCls, "font-mono uppercase tracking-wider placeholder:font-sans placeholder:normal-case placeholder:tracking-normal")} />
        </label>
        <Button type="submit" size="lg" disabled={disabled || !value.trim()}>
          {button}
        </Button>
      </form>
      {problem && <p role="alert" className="text-sm font-semibold text-danger">{problem}</p>}
    </div>
  );
}

/**
 * "Type booking ID or mobile": the typed way to find a guest, on every screen that finds one. Reads the text as the
 * server does (lib/ops/lookup.ts: a booking ID in any form, or a 10-digit mobile number) and hands over what it is;
 * anything else stays in the box with what to type. A handheld scanner's read never lands here: it is a ticket read.
 */
/** `camera`: also offer the phone's camera (screens that have no camera view of their own). */
export function GuestEntry({ onFind, label = "Type booking ID or mobile", placeholder = "Booking ID or mobile", button = "Find", camera = true, ...rest }: { onFind: (q: LookupQuery) => void; label?: string; placeholder?: string; disabled?: boolean; button?: string; shortcut?: string | string[]; camera?: boolean }) {
  const entry = (
    <ManualEntry
      {...rest}
      label={label}
      placeholder={placeholder}
      button={button}
      check={(v) => (readQuery(v) ? null : `${LOOKUP_HINT}.`)}
      onSubmit={(v) => {
        const q = readQuery(v);
        if (q) onFind(q);
      }}
    />
  );
  if (!camera) return entry;
  return (
    <div className="flex flex-col gap-1">
      <CameraScanButton
        disabled={rest.disabled}
        onCode={(code) => {
          const q = readQuery(code);
          if (q) onFind(q);
        }}
      />
      {entry}
    </div>
  );
}

/**
 * "Tap card": waits for a card read (or a typed number) and hands over the normalised number.
 * While `disabled` (busy, prices stale, notice open) reads are swallowed, not passed to another screen.
 */
export function TapCard({ title, hint, onCard, onTicket, disabled, disabledReason, tone = "brand" }: { title: string; hint?: string; onCard: (uid: string) => void; onTicket?: (code: string) => void; disabled?: boolean; disabledReason?: string; tone?: "brand" | "dark" }) {
  useCardReader({ card: disabled ? () => {} : onCard, ticket: disabled ? undefined : onTicket, block: true, priority: 10 });
  return (
    <div className="flex flex-col gap-3">
      <div className={cn("flex flex-col items-center gap-3 rounded-[28px] px-5 py-10 text-center", disabled ? "bg-muted text-surface" : tone === "dark" ? "bg-feature text-white" : "bg-brand text-on-brand")} aria-live="polite">
        <span className={cn("grid size-20 place-items-center rounded-full bg-white/15", !disabled && "animate-pulse")}>
          <CreditCard className="size-10" aria-hidden />
        </span>
        <p className="font-display text-3xl font-medium leading-tight">{title}</p>
        <p className="text-base opacity-90">{disabled ? disabledReason ?? "Please wait…" : hint ?? "Hold the card on the reader"}</p>
      </div>
      <ManualEntry
        label="Type card number"
        placeholder="Card number"
        shortcut="/"
        disabled={disabled}
        onSubmit={(v) => {
          const uid = normaliseCardUid(v);
          if (uid.length >= 4 && uid.length <= 32) onCard(uid);
        }}
      />
    </div>
  );
}

/** Shown in place of pay buttons' hints when this device can't be trusted to have current prices. */
export function PayBlocked() {
  const { canPay, online } = useOps();
  if (canPay) return null;
  return (
    <div role="alert" className="flex items-center gap-3 rounded-2xl bg-danger px-4 py-3 text-base font-semibold text-surface">
      <WifiOff className="size-6 shrink-0" />
      {online ? "Can't reach the server. Taking money is paused until this device reconnects." : "This device is offline. Taking money is paused until it reconnects."}
    </div>
  );
}

/** "Not sure it went through — Retry": the only way forward after an unknown outcome. Resends the same request. */
export function UnsureRetry({ action, what = "it" }: { action: { unsure: boolean; pending: boolean; retry(): void; state: { status: string; attempts?: number } }; what?: string }) {
  if (!action.unsure && !(action.pending && (action.state.attempts ?? 1) > 1)) return null;
  return (
    <ResultPanel tone="warn" title="Not sure it went through" sub={`The connection dropped while sending ${what}. Press Retry: it is safe, it can't be done twice.`}>
      <PanelButton onClick={action.retry} loading={action.pending} autoFocus shortcut={["Enter", "r"]}>
        <RefreshCw className="size-5" /> Retry
      </PanelButton>
    </ResultPanel>
  );
}

export function ErrorNote({ error, permission }: { error: unknown; permission?: Parameters<typeof describeOpsError>[1] }) {
  if (!error) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-2xl bg-danger-tint px-4 py-3 text-base font-semibold text-danger">
      <CircleAlert className="mt-0.5 size-5 shrink-0" /> {describeOpsError(error, permission)}
    </p>
  );
}

/** Blocking notice: something in the open cart costs something else now. Nothing can be paid until it is confirmed. */
export function PriceChangeNotice({ changes, total, onConfirm, onClear, unit = "" }: { changes: CartChange[]; total: number; onConfirm: () => void; onClear: () => void; unit?: string }) {
  if (changes.length === 0) return null;
  return (
    <ShortcutLayer>
    <div role="alertdialog" aria-modal="true" aria-labelledby="ops-price-title" className="fixed inset-0 z-[70] flex items-end justify-center bg-plum/60 p-3 sm:items-center">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[28px] bg-surface p-5 shadow-2xl">
        <div className="flex items-center gap-3 text-warn">
          <TriangleAlert className="size-8 shrink-0" />
          <h2 id="ops-price-title" className="font-display text-2xl font-medium text-ink">Prices changed</h2>
        </div>
        <p className="mt-1 text-base text-muted">The prices were updated while this order was open. Tell the customer the new total.</p>
        <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
          {changes.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0 font-semibold">
                {c.name}
                {c.kind === "limited" && <span className="block text-sm font-medium text-muted">Only {c.newQty} left (you had {c.oldQty})</span>}
                {c.kind === "gone" && <span className="block text-sm font-medium text-danger">No longer available: removed</span>}
              </span>
              {c.kind === "price" && (
                <span className="shrink-0 text-right text-lg tabular-nums">
                  <s className="text-muted">{rupees(c.oldPrice)}{unit}</s> → <b>{rupees(c.newPrice ?? 0)}{unit}</b>
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-col gap-2">
          <KeyButton size="lg" block autoFocus onClick={onConfirm} className="h-16 text-lg" shortcut="Enter">
            Confirm new total {rupees(total)}
          </KeyButton>
          <KeyButton size="lg" block variant="secondary" onClick={onClear} shortcut="Delete">
            Clear this order
          </KeyButton>
        </div>
      </div>
    </div>
    </ShortcutLayer>
  );
}

/** The member tags of whoever was just scanned ("Vip", "Prime Member"). Renders nothing when there are none. */
export function MemberTags({ tags, onDark, className }: { tags: string[] | undefined; onDark?: boolean; className?: string }) {
  if (!tags?.length) return null;
  return (
    <p className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label={`Member tags: ${tags.join(", ")}`}>
      {tags.map((t) => (
        <span key={t} className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-semibold", onDark ? "bg-surface text-ink" : "bg-spark text-spark-ink")}>
          <BadgeCheck className="size-4" aria-hidden /> {t}
        </span>
      ))}
    </p>
  );
}

export function GuestStrip({ guest, onClear }: { guest: OpsBookingView; onClear?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-tint px-4 py-3">
      <div className="min-w-0">
        <p className="truncate text-lg font-semibold text-brand-ink">{guest.name}</p>
        <p className="truncate text-sm text-brand-ink">
          {guest.phone ? `${guest.phone} · ` : ""}<span className="font-mono">{guest.code}</span>
        </p>
        <MemberTags tags={guest.memberTags} className="mt-1" />
      </div>
      {onClear && (
        <Button variant="secondary" size="sm" className="h-11 shrink-0" onClick={onClear}>
          Not this guest
        </Button>
      )}
    </div>
  );
}

/** Balance and credits of a card, compact. `foodNote` marks item credits as not spendable at F&B. */
export function CardFacts({ card, foodNote }: { card: OpsCardView; foodNote?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-base">
        <span className="font-mono font-semibold">{card.card.uid}</span>
        {card.card.holderName ? ` · ${card.card.holderName}` : ""}
      </p>
      <MemberTags tags={card.memberTags} onDark />
      {card.linked === false && <p className="rounded-lg bg-white/15 px-2 py-1 text-sm font-semibold">No holder on this card yet. Link it to their mobile number in Card lookup.</p>}
      {heldCredits(card.credits).length > 0 && (
        <ul className="flex flex-col gap-1 text-base">
          {heldCredits(card.credits).map((c) => (
            <li key={c.purse} className="flex justify-between gap-3">
              <span className={cn(c.entry && "font-semibold")}>{creditLine(c)}</span>
              <span className="shrink-0 opacity-90">{foodNote ? "not usable for food" : c.validToday ? "usable today" : "not today"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Phones: a sale's items are a long list and the total sits under it. While the total is off screen, a bar at the bottom
 * shows it and jumps to it. `targetId` is the element with the total and the pay button.
 */
export function TotalBar({ amount, count, targetId, label = "To collect" }: { amount: number; count: number; targetId: string; label?: string }) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const el = document.getElementById(targetId);
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setHidden(e.isIntersecting), { rootMargin: "0px 0px -40px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [targetId, count]);
  if (hidden || count === 0) return null;
  return (
    <button
      type="button"
      onClick={() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "center" })}
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex h-14 items-center justify-between gap-3 rounded-2xl bg-brand px-4 text-on-brand shadow-lift md:hidden"
    >
      <span className="text-sm font-semibold">{count} {count === 1 ? "item" : "items"} · {label}</span>
      <span className="flex items-center gap-1 text-xl font-semibold tabular-nums">{rupees(amount)} <ChevronDown className="size-5" aria-hidden /></span>
    </button>
  );
}
