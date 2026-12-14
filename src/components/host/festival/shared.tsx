"use client";

import type { BoothType, FestivalSetup, FestivalSetupInput, OpsPermission, SalesChannel, WalletConfig } from "@/contracts";
import { OPS_PERMISSIONS } from "@/contracts";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

/**
 * Client state for the Event tools screens.
 *
 * `FestivalSetup` is what the server last told us. The on/off switch, the price grid, the pass tiers
 * and the wallet settings are edited in a `Draft` and saved together (one PUT); booths, menus and
 * staff save as you go and only refresh their own part of the setup, so unsaved prices survive.
 */

export const UNLIMITED = 9999;

export interface DraftCell {
  /** Offered that day. */
  on: boolean;
  price: number | null;
  /** null = same as the online price. */
  counterPrice: number | null;
  /** null = unlimited. */
  qty: number | null;
  perOrderMax: number;
}
export interface DraftItem {
  itemKey: string;
  name: string;
  description: string;
  kind: "entry" | "addon";
  channel: SalesChannel;
  /** One per day of the event, keyed by session id. */
  cells: Record<string, DraftCell>;
}
export interface DraftPass {
  /** Stable React key; `id` is only set once the tier is saved. */
  key: string;
  id?: string;
  name: string;
  description: string;
  price: number | null;
  counterPrice: number | null;
  qty: number | null;
  perOrderMax: number;
  channel: SalesChannel;
  entryAllDays: boolean;
  /** Add-on item key → how many come with the pass. */
  credits: Record<string, number>;
}
export interface Draft {
  enabled: boolean;
  wallet: WalletConfig;
  items: DraftItem[];
  passes: DraftPass[];
}

export const blankCell = (on = false): DraftCell => ({ on, price: null, counterPrice: null, qty: null, perOrderMax: 10 });

export function draftFrom(s: FestivalSetup): Draft {
  return {
    enabled: s.config.enabled,
    wallet: { ...s.config.wallet },
    items: s.items.map((i) => ({
      itemKey: i.itemKey,
      name: i.name,
      description: i.description,
      kind: i.kind,
      channel: i.channel,
      cells: Object.fromEntries(
        s.sessions.map((day) => {
          const d = i.days.find((x) => x.sessionId === day.id);
          return [day.id, d ? { on: true, price: d.price, counterPrice: d.counterPrice, qty: d.qty >= UNLIMITED ? null : d.qty, perOrderMax: d.perOrderMax } : blankCell()];
        }),
      ),
    })),
    passes: s.passes.map((p) => ({
      key: p.id,
      id: p.id,
      name: p.name,
      description: p.description,
      price: p.price,
      counterPrice: p.counterPrice,
      qty: p.qty >= UNLIMITED ? null : p.qty,
      perOrderMax: p.perOrderMax,
      channel: p.channel,
      entryAllDays: p.includes.entryAllDays,
      credits: Object.fromEntries(p.includes.credits.map((c) => [c.itemKey, c.qty])),
    })),
  };
}

/** What the PUT sends. Blank price = free, blank stock = unlimited, days switched off are left out. */
export function inputFrom(d: Draft, s: FestivalSetup): FestivalSetupInput {
  const addons = d.items.filter((i) => i.kind === "addon");
  return {
    enabled: d.enabled,
    wallet: d.wallet,
    items: d.items.map((i) => ({
      itemKey: i.itemKey,
      name: i.name.trim(),
      description: i.description,
      kind: i.kind,
      channel: i.channel,
      days: s.sessions
        .filter((day) => i.cells[day.id]?.on)
        .map((day) => {
          const c = i.cells[day.id];
          return { sessionId: day.id, price: c.price ?? 0, counterPrice: c.counterPrice, qty: c.qty ?? UNLIMITED, perOrderMax: c.perOrderMax };
        }),
    })),
    passes: d.passes.map((p) => ({
      ...(p.id ? { id: p.id } : {}),
      name: p.name.trim(),
      description: p.description,
      price: p.price ?? 0,
      counterPrice: p.counterPrice,
      qty: p.qty ?? UNLIMITED,
      perOrderMax: p.perOrderMax,
      channel: p.channel,
      includes: {
        entryAllDays: p.entryAllDays,
        credits: addons.filter((a) => (p.credits[a.itemKey] ?? 0) > 0).map((a) => ({ itemKey: a.itemKey, label: a.name.trim(), qty: p.credits[a.itemKey] })),
      },
    })),
  };
}

/** A readable id for a new add-on, from its name, not clashing with the ones in use. Never changes afterwards. */
export function newItemKey(name: string, taken: string[]): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "item";
  let key = base;
  for (let n = 2; taken.includes(key) || key === "season-pass"; n++) key = `${base}-${n}`;
  return key;
}

// --- API ---------------------------------------------------------------------

const base = (listingId: string) => `/api/host/festival/${listingId}`;
export const festivalApi = {
  save: (id: string, input: FestivalSetupInput) => api<FestivalSetup>(base(id), { method: "PUT", body: input }),
  addBooth: (id: string, body: unknown) => api<FestivalSetup>(`${base(id)}/booths`, { body }),
  updateBooth: (id: string, boothId: string, body: unknown) => api<FestivalSetup>(`${base(id)}/booths/${boothId}`, { method: "PATCH", body }),
  removeBooth: (id: string, boothId: string) => api<FestivalSetup>(`${base(id)}/booths/${boothId}`, { method: "DELETE" }),
  addItem: (id: string, boothId: string, body: unknown) => api<FestivalSetup>(`${base(id)}/booths/${boothId}/items`, { body }),
  updateItem: (id: string, boothId: string, itemId: string, body: unknown) => api<FestivalSetup>(`${base(id)}/booths/${boothId}/items/${itemId}`, { method: "PATCH", body }),
  removeItem: (id: string, boothId: string, itemId: string) => api<FestivalSetup>(`${base(id)}/booths/${boothId}/items/${itemId}`, { method: "DELETE" }),
  addStaff: (id: string, body: unknown) => api<FestivalSetup>(`${base(id)}/staff`, { body }),
  updateStaff: (id: string, staffId: string, body: unknown) => api<FestivalSetup>(`${base(id)}/staff/${staffId}`, { method: "PATCH", body }),
  removeStaff: (id: string, staffId: string) => api<FestivalSetup>(`${base(id)}/staff/${staffId}`, { method: "DELETE" }),
};

// --- Words -------------------------------------------------------------------

export const CHANNELS: [SalesChannel, string][] = [
  ["both", "Online + counter"],
  ["online", "Online only"],
  ["counter", "Counter only"],
];

/** Booth types in the order they are listed, in plain language (from the contract's notes). */
export const BOOTH_TYPES: { type: BoothType; label: string; plural: string; about: string }[] = [
  { type: "gate", label: "Gate", plural: "Gates", about: "Scans ticket QR codes and lets people in, and can give them a card or top one up." },
  { type: "desk", label: "Help desk", plural: "Help desks", about: "Hands out tap cards, puts bought add-ons on them, and sells tickets and add-ons at the counter." },
  { type: "topup", label: "Top-up counter", plural: "Top-up counters", about: "Adds money to tap cards." },
  { type: "fnb", label: "Food & drinks", plural: "Food & drinks", about: "Takes payment from tap cards for items on its menu." },
  { type: "activity", label: "Activity", plural: "Activities", about: "Takes one credit of an add-on (a movie seat, a ride) from a card or ticket." },
];

export const STAFF_PRESETS: { label: string; permissions: OpsPermission[] }[] = [
  { label: "Gate", permissions: ["scan", "issue_card", "topup", "lookup"] },
  { label: "Gate (scan only)", permissions: ["scan", "lookup"] },
  { label: "Help desk", permissions: ["scan", "issue_card", "sell", "lookup"] },
  { label: "Top-up counter", permissions: ["topup", "lookup"] },
  { label: "Food / activity booth", permissions: ["charge", "lookup"] },
  { label: "Food vendor (own menu)", permissions: ["charge", "menu", "lookup"] },
  { label: "Supervisor", permissions: [...OPS_PERMISSIONS] },
];
export const samePermissions = (a: OpsPermission[], b: OpsPermission[]) => a.length === b.length && a.every((x) => b.includes(x));

// --- Small inputs ------------------------------------------------------------

/** Whole-number input that can be left blank (`null`). Rupee amounts and counts only, so digits only. */
export function NumInput({
  value, onChange, label, placeholder, prefix, max = 1_000_000, disabled, className,
}: { value: number | null; onChange: (v: number | null) => void; label: string; placeholder?: string; prefix?: string; max?: number; disabled?: boolean; className?: string }) {
  return (
    <span className={cn("flex h-10 min-w-0 items-center rounded-lg border border-line-strong bg-surface focus-within:border-brand focus-within:shadow-[0_0_0_3px_var(--color-tint)]", disabled && "bg-field text-muted", className)}>
      {prefix && <span className="pl-2.5 text-sm text-muted" aria-hidden>{prefix}</span>}
      <input
        value={value ?? ""}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 7);
          onChange(digits === "" ? null : Math.min(max, Number(digits)));
        }}
        inputMode="numeric"
        placeholder={placeholder}
        aria-label={label}
        disabled={disabled}
        className="h-full w-full min-w-0 bg-transparent px-2 text-[15px] tabular-nums outline-none placeholder:text-subtle"
      />
    </span>
  );
}

export function Switch({ on, set, label, disabled }: { on: boolean; set: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => set(!on)} className="grid size-10 shrink-0 place-items-center disabled:opacity-50">
      <span className={cn("relative h-6 w-10 rounded-full transition-colors", on ? "bg-brand" : "bg-line-strong")}>
        <span className={cn("absolute top-[2px] size-[20px] rounded-full bg-surface transition-[left]", on ? "left-[18px]" : "left-[2px]")} />
      </span>
    </button>
  );
}

export const selectCls = "h-10 rounded-lg border border-line-strong bg-surface px-2.5 text-sm font-medium outline-none focus:border-brand";

/** A short explanation box at the top of a tab. */
export function Note({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "warn" }) {
  return <p className={cn("rounded-xl px-3.5 py-3 text-sm", tone === "warn" ? "bg-warn-tint text-warn" : "bg-tint text-brand-ink")}>{children}</p>;
}
