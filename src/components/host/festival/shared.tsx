"use client";

import type { BoothType, EntryMode, FestivalSetup, FestivalSetupInput, GuestListAddResult, GuestListInput, GuestListsSetup, OpsPermission, SalesChannel, WalletConfig, WalletPageConfig } from "@/contracts";
import { DEFAULT_DAY_ENDS_MINS, DEFAULT_WALLET_PAGE, ItemKeySchema, OPS_PERMISSIONS, TICKET_PRICE_MAX } from "@/contracts";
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
  /** Add-ons: what this day is when days differ (the film showing). Blank = none. */
  title: string;
}
export interface DraftItem {
  itemKey: string;
  name: string;
  description: string;
  kind: "entry" | "addon";
  channel: SalesChannel;
  featured: boolean;
  /** Heading in the guests' ticket list; blank = none. */
  section: string;
  /** One per day of the event, keyed by session id. */
  cells: Record<string, DraftCell>;
}
export interface DraftPass {
  /** Stable React key; `id` is only set once the tier is saved. */
  key: string;
  id?: string;
  /** The product this pass is a tier of (an item key). Fixed once the pass is saved. */
  group: string;
  name: string;
  description: string;
  price: number | null;
  counterPrice: number | null;
  qty: number | null;
  perOrderMax: number;
  channel: SalesChannel;
  featured: boolean;
  section: string;
  entryAllDays: boolean;
  /** Add-on item key → how many come with the pass. */
  credits: Record<string, number>;
  /** Member tags (keys) the buyer gets with the pass. */
  tags: string[];
}
export interface Draft {
  enabled: boolean;
  wallet: WalletConfig;
  entryMode: EntryMode;
  walletPage: WalletPageConfig;
  dayEndsMins: number;
  items: DraftItem[];
  passes: DraftPass[];
}

export const blankCell = (on = false): DraftCell => ({ on, price: null, counterPrice: null, qty: null, perOrderMax: 10, title: "" });

export function draftFrom(s: FestivalSetup): Draft {
  return {
    enabled: s.config.enabled,
    wallet: { ...s.config.wallet },
    entryMode: s.config.entryMode ?? "qr",
    walletPage: { ...(s.config.walletPage ?? DEFAULT_WALLET_PAGE) },
    dayEndsMins: s.config.dayEndsMins ?? DEFAULT_DAY_ENDS_MINS,
    items: s.items.map((i) => ({
      itemKey: i.itemKey,
      name: i.name,
      description: i.description,
      kind: i.kind,
      channel: i.channel,
      featured: !!i.featured,
      section: i.section ?? "",
      cells: Object.fromEntries(
        s.sessions.map((day) => {
          const d = i.days.find((x) => x.sessionId === day.id);
          return [day.id, d ? { on: true, price: d.price, counterPrice: d.counterPrice, qty: d.qty >= UNLIMITED ? null : d.qty, perOrderMax: d.perOrderMax, title: d.title ?? "" } : blankCell()];
        }),
      ),
    })),
    passes: s.passes.map((p) => ({
      key: p.id,
      id: p.id,
      group: p.group ?? PASS_GROUP,
      name: p.name,
      description: p.description,
      price: p.price,
      counterPrice: p.counterPrice,
      qty: p.qty >= UNLIMITED ? null : p.qty,
      perOrderMax: p.perOrderMax,
      channel: p.channel,
      featured: !!p.featured,
      section: p.section ?? "",
      entryAllDays: p.includes.entryAllDays,
      credits: Object.fromEntries(p.includes.credits.map((c) => [c.itemKey, c.qty])),
      tags: p.includes.tags ?? [],
    })),
  };
}

/** What the PUT sends. Blank price = free, blank stock = unlimited, days switched off are left out. */
export function inputFrom(d: Draft, s: FestivalSetup): FestivalSetupInput {
  const addons = d.items.filter((i) => i.kind === "addon");
  return {
    enabled: d.enabled,
    wallet: d.wallet,
    entryMode: d.entryMode,
    walletPage: d.walletPage,
    dayEndsMins: d.dayEndsMins,
    items: d.items.map((i) => ({
      itemKey: i.itemKey,
      name: i.name.trim(),
      description: i.description,
      kind: i.kind,
      channel: i.channel,
      featured: i.featured,
      section: i.section.trim(),
      days: s.sessions
        .filter((day) => i.cells[day.id]?.on)
        .map((day) => {
          const c = i.cells[day.id];
          return { sessionId: day.id, price: c.price ?? 0, counterPrice: c.counterPrice, qty: c.qty ?? UNLIMITED, perOrderMax: c.perOrderMax, ...(i.kind === "addon" && c.title?.trim() ? { title: c.title.trim() } : {}) };
        }),
    })),
    passes: passGroups(d.passes).flatMap((g) => g.passes).map((p) => ({
      ...(p.id ? { id: p.id } : {}),
      group: p.group,
      name: p.name.trim(),
      description: p.description,
      price: p.price ?? 0,
      counterPrice: p.counterPrice,
      qty: p.qty ?? UNLIMITED,
      perOrderMax: p.perOrderMax,
      channel: p.channel,
      featured: p.featured,
      section: p.section.trim(),
      includes: {
        entryAllDays: p.entryAllDays,
        credits: addons.filter((a) => (p.credits[a.itemKey] ?? 0) > 0).map((a) => ({ itemKey: a.itemKey, label: a.name.trim(), qty: p.credits[a.itemKey] })),
        ...(p.tags.length ? { tags: p.tags } : {}),
      },
    })),
  };
}

/** The product a pass belongs to when nothing else is said: the event's season pass. */
export const PASS_GROUP = "season-pass";

/** A readable id for a new add-on or pass product, from its name, not clashing with `taken` (every item key and pass group). Never changes afterwards. */
export function newItemKey(name: string, taken: string[], fallback = "item"): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || fallback;
  let key = base;
  for (let n = 2; taken.includes(key) || !ItemKeySchema.safeParse(key).success; n++) key = `${base}-${n}`;
  return key;
}

/** Every item key and pass group in the draft: a new one must not reuse any of them. */
export const takenKeys = (d: Draft) => [...new Set([...d.items.map((i) => i.itemKey), ...d.passes.map((p) => p.group), PASS_GROUP, "entry"])];

/** Passes by product, in the order each product first appears, tiers in order inside it. */
export function passGroups(passes: DraftPass[]): { group: string; passes: DraftPass[] }[] {
  const out: { group: string; passes: DraftPass[] }[] = [];
  for (const p of passes) {
    const g = out.find((x) => x.group === p.group);
    if (g) g.passes.push(p);
    else out.push({ group: p.group, passes: [p] });
  }
  return out;
}

/** How a pass product is called on screen: "season-pass" → "Season pass". */
export const groupLabel = (group: string) => {
  const words = group.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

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
  guestLists: (id: string) => api<GuestListsSetup>(`${base(id)}/guest-lists`),
  addGuestList: (id: string, body: GuestListInput) => api<GuestListsSetup>(`${base(id)}/guest-lists`, { body }),
  updateGuestList: (id: string, listId: string, body: GuestListInput) => api<GuestListsSetup>(`${base(id)}/guest-lists/${listId}`, { method: "PUT", body }),
  removeGuestList: (id: string, listId: string) => api<GuestListsSetup>(`${base(id)}/guest-lists/${listId}`, { method: "DELETE" }),
  addGuests: (id: string, listId: string, people: string) => api<GuestListAddResult>(`${base(id)}/guest-lists/${listId}/members`, { body: { people } }),
  removeGuest: (id: string, listId: string, memberId: string) => api<GuestListsSetup>(`${base(id)}/guest-lists/${listId}/members/${memberId}`, { method: "DELETE" }),
};

// --- Words -------------------------------------------------------------------

export const CHANNELS: [SalesChannel, string][] = [
  ["both", "On the site and at the venue"],
  ["online", "On the site only"],
  ["counter", "At the venue only"],
];

/** Under the "Sold where" choice when it is "At the venue only". */
export const VENUE_ONLY_HINT = "Shown on the event page with its price, but not bookable on the site. Staff sell it at the venue; credits from a pass still work.";

/** Booth types in the order they are listed, in plain language (from the contract's notes). */
export const BOOTH_TYPES: { type: BoothType; label: string; plural: string; about: string }[] = [
  { type: "gate", label: "Entry gate", plural: "Entry gates", about: "Lets people in: scans the ticket QR, or takes the day's entry credit from the tap card." },
  { type: "desk", label: "Box office", plural: "Box offices", about: "Finds a guest by booking code or mobile number, sells entry, add-ons and passes, and puts everything on a tap card." },
  { type: "topup", label: "Recharge counter", plural: "Recharge counters", about: "Adds money to tap cards." },
  { type: "fnb", label: "Food & drinks", plural: "Food & drinks", about: "Takes payment from tap cards for items on its menu." },
  { type: "activity", label: "Event stall", plural: "Event stalls", about: "Takes credits of an add-on (a movie seat, a ride) from a card or ticket." },
  { type: "billing", label: "Food billing counter", plural: "Food billing counters", about: "Takes the order for every food stall in one bill, paid by cash, UPI or card, and prints a kitchen ticket for each stall. Works without tap cards." },
];

export const STAFF_PRESETS: { label: string; permissions: OpsPermission[] }[] = [
  { label: "Entry gate", permissions: ["scan", "issue_card", "topup", "lookup"] },
  { label: "Entry gate (scan only)", permissions: ["scan", "lookup"] },
  { label: "Box office", permissions: ["scan", "issue_card", "sell", "lookup"] },
  { label: "Recharge counter", permissions: ["topup", "lookup"] },
  { label: "Food billing counter", permissions: ["bill"] },
  { label: "Food billing counter (can give discounts)", permissions: ["bill", "discount", "refund"] },
  { label: "Food stall / event stall", permissions: ["charge", "lookup"] },
  { label: "Event stall (can sell its add-on)", permissions: ["charge", "sell", "lookup"] },
  { label: "Food vendor (marks items out of stock)", permissions: ["charge", "menu", "lookup"] },
  { label: "Supervisor", permissions: [...OPS_PERMISSIONS] },
];
export const samePermissions = (a: OpsPermission[], b: OpsPermission[]) => a.length === b.length && a.every((x) => b.includes(x));

// --- Small inputs ------------------------------------------------------------

/** Whole-number input that can be left blank (`null`). Rupee amounts and counts only, so digits only. */
export function NumInput({
  value, onChange, label, placeholder, prefix, max = TICKET_PRICE_MAX, disabled, className,
}: { value: number | null; onChange: (v: number | null) => void; label: string; placeholder?: string; prefix?: string; max?: number; disabled?: boolean; className?: string }) {
  return (
    <span className={cn("flex h-10 min-w-0 items-center rounded-lg border border-line-strong bg-surface focus-within:border-brand focus-within:shadow-[0_0_0_3px_var(--color-tint)]", disabled && "bg-field text-muted", className)}>
      {prefix && <span className="pl-2.5 text-sm text-muted" aria-hidden>{prefix}</span>}
      <input
        value={value ?? ""}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, String(max).length);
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

/** Section names already in use on this event, for the "pick one" chips. */
export const sectionsOf = (d: Draft) => [...new Set([...d.items.map((i) => i.section.trim()), ...d.passes.map((p) => p.section.trim())].filter(Boolean))];

/** "Section" on an item or a pass: free text, with the event's other sections one tap away. */
export function SectionField({ value, set, known }: { value: string; set: (v: string) => void; known: string[] }) {
  const others = known.filter((k) => k !== value.trim());
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">Section in the ticket list (optional)</span>
      <input value={value} onChange={(e) => set(e.target.value.slice(0, 40))} placeholder="e.g. Rides" className="h-10 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-sm outline-none focus:border-brand" />
      {others.length > 0 && (
        <span className="flex flex-wrap gap-1.5 pt-0.5">
          {others.map((k) => (
            <button key={k} type="button" onClick={() => set(k)} className="min-h-7 rounded-full border border-line-strong px-2.5 text-xs font-medium hover:bg-field">{k}</button>
          ))}
        </span>
      )}
    </label>
  );
}
