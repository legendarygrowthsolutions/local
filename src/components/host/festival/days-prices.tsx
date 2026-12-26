"use client";

import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DEFAULT_DAY_ENDS_MINS, type FestivalSetup, type SalesChannel } from "@/contracts";
import { formatDate, formatMins } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { CHANNELS, VENUE_ONLY_HINT, NumInput, Note, Switch, blankCell, newItemKey, selectCls, sectionsOf, takenKeys, SectionField, type Draft, type DraftCell, type DraftItem } from "./shared";
import { urlId } from "@/lib/url-id";

type Props = { setup: FestivalSetup; draft: Draft; setDraft: (fn: (d: Draft) => Draft) => void };

/**
 * The price grid: one row per item (Entry first, then add-ons), one column per day. On a phone each
 * item is a card with a row per day. Every cell has its own online price, counter price and stock.
 */
export function DaysPrices({ setup, draft, setDraft }: Props) {
  const [newName, setNewName] = useState("");
  const days = setup.sessions;
  const soldOf = (itemKey: string, sessionId: string) => setup.items.find((i) => i.itemKey === itemKey)?.sold[sessionId] ?? 0;
  const totalSold = (itemKey: string) => Object.values(setup.items.find((i) => i.itemKey === itemKey)?.sold ?? {}).reduce((a, b) => a + b, 0);

  const patchItem = (itemKey: string, patch: Partial<DraftItem>) => setDraft((d) => ({ ...d, items: d.items.map((i) => (i.itemKey === itemKey ? { ...i, ...patch } : i)) }));
  const patchCell = (itemKey: string, sessionId: string, patch: Partial<DraftCell>) =>
    setDraft((d) => ({ ...d, items: d.items.map((i) => (i.itemKey === itemKey ? { ...i, cells: { ...i.cells, [sessionId]: { ...(i.cells[sessionId] ?? blankCell()), ...patch } } } : i)) }));

  const toggleDay = (item: DraftItem, sessionId: string, on: boolean) => {
    const sold = soldOf(item.itemKey, sessionId);
    if (!on && sold > 0) {
      // A day with sales can't be taken off; stopping sales means no stock beyond what is sold.
      patchCell(item.itemKey, sessionId, { qty: sold });
      toast(`${sold} already sold, so this day stays on the list. Stock is now ${sold}: no more can be bought.`);
      return;
    }
    patchCell(item.itemKey, sessionId, { on });
  };

  const copyFirst = (item: DraftItem) => {
    const first = days.map((d) => item.cells[d.id]).find((c) => c?.on);
    if (!first || first.price === null) return toast.error("Set the first day's price, then copy it across");
    setDraft((d) => ({
      ...d,
      items: d.items.map((i) =>
        i.itemKey !== item.itemKey
          ? i
          : { ...i, cells: Object.fromEntries(days.map((day) => { const c = i.cells[day.id] ?? blankCell(); return [day.id, c.on ? { ...c, price: first.price, counterPrice: first.counterPrice } : { ...first }]; })) },
      ),
    }));
    toast.success(`${item.name || "Item"}: every day now costs the same as ${days[0].label}`);
  };

  const remove = (item: DraftItem) => setDraft((d) => ({ ...d, items: d.items.filter((i) => i.itemKey !== item.itemKey) }));

  const add = (kind: "entry" | "addon", name: string) => {
    const clean = name.trim();
    if (!clean) return toast.error("Give the add-on a name first, like “Movie Night”");
    setDraft((d) => {
      const itemKey = kind === "entry" && !d.items.some((i) => i.itemKey === "entry") ? "entry" : newItemKey(clean, takenKeys(d));
      const item: DraftItem = { itemKey, name: clean, description: "", kind, channel: "both", featured: false, section: "", cells: Object.fromEntries(days.map((day) => [day.id, blankCell(true)])) };
      // Entry rows stay above add-ons.
      const entries = d.items.filter((i) => i.kind === "entry");
      const addons = d.items.filter((i) => i.kind === "addon");
      return { ...d, items: kind === "entry" ? [...entries, item, ...addons] : [...entries, ...addons, item] };
    });
    setNewName("");
  };

  if (days.length === 0)
    return (
      <EmptyState
        title="Add the event's days first"
        body="Event tools work from the dates on the listing. Add each day of the event in the listing editor, then come back to set prices."
        action={
          <Button asChild size="sm">
            <Link href={`/host/listings/${urlId(setup.listing.id)}/edit`}>Open the listing editor</Link>
          </Button>
        }
      />
    );

  const hasEntry = draft.items.some((i) => i.kind === "entry");

  return (
    <div className="flex flex-col gap-4">
      <Note>
        Set a price for each day. <b>Online</b> is what people pay when they book ahead; <b>Counter</b> is what staff charge at the venue (leave it blank to charge the same). Leave <b>Stock</b> blank for no limit.
      </Note>

      {!hasEntry && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-dashed border-line-strong bg-surface p-4">
          <div>
            <p className="font-semibold">Start with the entry ticket</p>
            <p className="text-sm text-muted">Entry lets someone in for one day. Add-ons are extras on top of it.</p>
          </div>
          <Button size="sm" onClick={() => add("entry", "Entry")}>
            <Plus className="size-4" /> Add entry ticket
          </Button>
        </div>
      )}

      {/* Desktop: the grid */}
      {draft.items.length > 0 && (
        <div className="hidden overflow-x-auto rounded-[20px] border border-line bg-surface md:block">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="sticky left-0 z-10 w-[252px] min-w-[252px] bg-surface px-5 py-3 font-semibold">Item</th>
                {days.map((d) => (
                  <th key={d.id} className="min-w-[176px] px-3 py-3 font-semibold">
                    <span className="block text-sm text-ink">{d.label}</span>
                    {formatDate(d.day)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {draft.items.map((item) => (
                <tr key={item.itemKey} className="border-b border-line align-top last:border-0">
                  <td className="sticky left-0 z-10 bg-surface px-5 py-4">
                    <ItemHead item={item} sections={sectionsOf(draft)} sold={totalSold(item.itemKey)} firstDay={days[0].label} multiDay={days.length > 1} onPatch={(p) => patchItem(item.itemKey, p)} onCopy={() => copyFirst(item)} onRemove={() => remove(item)} />
                  </td>
                  {days.map((d) => (
                    <td key={d.id} className="px-3 py-4">
                      <Cell cell={item.cells[d.id] ?? blankCell()} sold={soldOf(item.itemKey, d.id)} what={`${item.name} ${d.label}`} venueOnly={item.channel === "counter"} addon={item.kind === "addon"} onPatch={(p) => patchCell(item.itemKey, d.id, p)} onToggle={(on) => toggleDay(item, d.id, on)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Phone: one card per item, one row per day */}
      <div className="flex flex-col gap-4 md:hidden">
        {draft.items.map((item) => (
          <section key={item.itemKey} className="rounded-[20px] border border-line bg-surface">
            <div className="border-b border-line p-4">
              <ItemHead item={item} sections={sectionsOf(draft)} sold={totalSold(item.itemKey)} firstDay={days[0].label} multiDay={days.length > 1} onPatch={(p) => patchItem(item.itemKey, p)} onCopy={() => copyFirst(item)} onRemove={() => remove(item)} />
            </div>
            <ul className="divide-y divide-line">
              {days.map((d) => (
                <li key={d.id} className="p-4">
                  <Cell
                    cell={item.cells[d.id] ?? blankCell()}
                    sold={soldOf(item.itemKey, d.id)}
                    what={`${item.name} ${d.label}`}
                    venueOnly={item.channel === "counter"}
                    addon={item.kind === "addon"}
                    title={<><span className="font-semibold">{d.label}</span> <span className="text-sm text-muted">{formatDate(d.day)}</span></>}
                    onPatch={(p) => patchCell(item.itemKey, d.id, p)}
                    onToggle={(on) => toggleDay(item, d.id, on)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          add("addon", newName);
        }}
        className="flex flex-col gap-2 rounded-[20px] border border-line bg-surface p-4 sm:flex-row sm:items-end"
      >
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-sm font-semibold">Add an add-on</span>
          <span className="text-xs text-muted">An extra people buy on top of entry: a movie night, a DJ set, a ride. Two screenings a day? Add one per screening (“Screening 1 · 6 PM”, “Screening 2 · 9 PM”) and fill in each day&apos;s film under What&apos;s on.</span>
          <input value={newName} onChange={(e) => setNewName(e.target.value.slice(0, 60))} placeholder="Name, e.g. Movie Night" className="h-11 rounded-xl border border-line-strong px-3.5 outline-none focus:border-brand" aria-label="Add-on name" />
        </label>
        <Button type="submit" variant="secondary">
          <Plus className="size-4" /> Add add-on
        </Button>
      </form>

      <DayEnds value={draft.dayEndsMins} set={(dayEndsMins) => setDraft((d) => ({ ...d, dayEndsMins }))} />
    </div>
  );
}

/** When a day ends for staff and stats: what happens after midnight, until then, is still the night before. */
function DayEnds({ value, set }: { value: number; set: (mins: number) => void }) {
  const choices = [...new Set([...Array.from({ length: 11 }, (_, h) => h * 60), value])].sort((a, b) => a - b);
  const at = formatMins(value, { compact: true });
  return (
    <div className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-semibold">Day ends at</p>
        <p className="text-xs text-muted">
          {value > 0
            ? `Until ${at}, bills, counter sales and entry after midnight count as the night before, and tickets for the new day don't scan yet. Online sales still close at the day's listed end time.`
            : "Each day ends at midnight: a bill at 12:15 AM counts on the new date, and staff can't let people in or sell for the night before."}
        </p>
      </div>
      <Select value={value} onChange={(v) => set(Number(v))} className={cn(selectCls, "h-11 w-full shrink-0 sm:w-48")} aria-label="Day ends at">
        {choices.map((m) => (
          <option key={m} value={m}>{`${m === 0 ? "Midnight" : formatMins(m, { compact: true })}${m === DEFAULT_DAY_ENDS_MINS ? " (default)" : ""}`}</option>
        ))}
      </Select>
    </div>
  );
}

/** Sold only at the venue: one price, the one staff charge. A counter price set earlier becomes that price. */
const onePrice = (cells: DraftItem["cells"]): DraftItem["cells"] =>
  Object.fromEntries(Object.entries(cells).map(([day, c]) => [day, c.counterPrice === null ? c : { ...c, price: c.counterPrice, counterPrice: null }]));

function ItemHead({ item, sections, sold, firstDay, multiDay, onPatch, onCopy, onRemove }: { item: DraftItem; sections: string[]; sold: number; firstDay: string; multiDay: boolean; onPatch: (p: Partial<DraftItem>) => void; onCopy: () => void; onRemove: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", item.kind === "entry" ? "bg-tint text-brand-ink" : "bg-field text-muted")}>{item.kind === "entry" ? "Entry" : "Add-on"}</span>
        {sold > 0 && <span className="text-xs text-muted">{sold} sold</span>}
      </div>
      <input value={item.name} onChange={(e) => onPatch({ name: e.target.value.slice(0, 60) })} aria-label="Name" placeholder="Name" className="h-10 w-full rounded-lg border border-line-strong px-2.5 font-semibold outline-none focus:border-brand" />
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted">Sold where</span>
        <Select value={item.channel} onChange={(val) => onPatch(val === "counter" ? { channel: "counter", cells: onePrice(item.cells) } : { channel: val as SalesChannel })} className={selectCls}>
          {CHANNELS.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </Select>
      </label>
      {item.channel === "counter" && <p className="text-xs text-muted">{VENUE_ONLY_HINT}</p>}
      <SectionField value={item.section} set={(section) => onPatch({ section })} known={sections} />
      <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] font-medium">
        <input type="checkbox" checked={item.featured} onChange={(e) => onPatch({ featured: e.target.checked })} className="size-4 accent-[var(--color-brand)]" />
        Featured: shown first and highlighted
      </label>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
        {multiDay && (
          <button type="button" onClick={onCopy} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-brand hover:underline">
            <Copy className="size-3.5" /> Copy {firstDay} price to all days
          </button>
        )}
        {sold > 0 ? (
          <span className="text-xs text-muted">Can&apos;t be removed: it has sales</span>
        ) : (
          <button type="button" onClick={onRemove} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-danger hover:underline">
            <Trash2 className="size-3.5" /> Remove
          </button>
        )}
      </div>
    </div>
  );
}

function Cell({ cell, sold, what, title, venueOnly = false, addon = false, onPatch, onToggle }: { cell: DraftCell; sold: number; what: string; title?: React.ReactNode; venueOnly?: boolean; addon?: boolean; onPatch: (p: Partial<DraftCell>) => void; onToggle: (on: boolean) => void }) {
  // Sold only at the venue there's one price; a counter price left over from before stays visible so it can be cleared.
  const showCounter = !venueOnly || cell.counterPrice !== null;
  const stopped = cell.on && cell.qty !== null && cell.qty <= sold;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0">{title ?? <span className={cn("text-xs font-semibold", cell.on ? "text-free" : "text-subtle")}>{cell.on ? "On sale" : "Not offered"}</span>}</span>
        <Switch on={cell.on} set={onToggle} label={`${what}: offered this day`} />
      </div>
      {cell.on ? (
        <>
          <div className={cn("grid gap-2 md:grid-cols-1 md:gap-1.5", showCounter ? "grid-cols-3" : "grid-cols-2")}>
            <Labelled label={venueOnly ? "Price" : "Online"}>
              <NumInput value={cell.price} onChange={(price) => onPatch({ price })} label={`${what} ${venueOnly ? "price" : "online price"}`} prefix="₹" placeholder="Price" className={cell.price === null ? "border-warn" : undefined} />
            </Labelled>
            {showCounter && (
              <Labelled label="Counter">
                <NumInput value={cell.counterPrice} onChange={(counterPrice) => onPatch({ counterPrice })} label={`${what} counter price`} prefix="₹" placeholder="Same" />
              </Labelled>
            )}
            <Labelled label="Stock">
              <NumInput value={cell.qty} onChange={(qty) => onPatch({ qty: qty === null ? null : Math.min(9998, qty) })} label={`${what} stock`} placeholder="No limit" />
            </Labelled>
          </div>
          {addon && (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] font-medium text-muted">What&apos;s on (optional)</span>
              <input value={cell.title} onChange={(e) => onPatch({ title: e.target.value.slice(0, 60) })} aria-label={`${what}: what's on`} placeholder="e.g. Inception" className="h-9 w-full rounded-lg border border-line-strong px-2.5 text-sm outline-none focus:border-brand" />
            </label>
          )}
          <p className={cn("text-xs", stopped ? "font-semibold text-warn" : "text-muted")}>
            {sold} sold{cell.qty !== null && ` of ${cell.qty}`}
            {stopped && " · sales stopped"}
          </p>
        </>
      ) : (
        title && <p className="text-xs text-subtle">Not offered this day</p>
      )}
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 md:flex-row md:items-center md:gap-2">
      <span className="text-[11px] font-medium text-muted md:w-14 md:shrink-0">{label}</span>
      {children}
    </label>
  );
}
