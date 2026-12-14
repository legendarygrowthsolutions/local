"use client";

import { Select } from "@/components/ui/select";
import { ArrowDown, ArrowUp, Minus, Plus, Trash2 } from "lucide-react";
import type { FestivalSetup, SalesChannel } from "@/contracts";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/host/ops-ui";
import { CHANNELS, NumInput, Note, selectCls, type Draft, type DraftPass } from "./shared";

type Props = { setup: FestivalSetup; draft: Draft; setDraft: (fn: (d: Draft) => Draft) => void };

/** Season-pass tiers, in the order they go on sale. */
export function Passes({ setup, draft, setDraft }: Props) {
  const addons = draft.items.filter((i) => i.kind === "addon");
  const soldOf = (p: DraftPass) => setup.passes.find((x) => x.id === p.id)?.sold ?? 0;
  const patch = (key: string, p: Partial<DraftPass>) => setDraft((d) => ({ ...d, passes: d.passes.map((x) => (x.key === key ? { ...x, ...p } : x)) }));
  const move = (i: number, by: -1 | 1) =>
    setDraft((d) => {
      const passes = [...d.passes];
      const j = i + by;
      if (j < 0 || j >= passes.length) return d;
      [passes[i], passes[j]] = [passes[j], passes[i]];
      return { ...d, passes };
    });
  const add = () =>
    setDraft((d) => ({
      ...d,
      passes: [...d.passes, { key: `new-${Date.now()}`, name: d.passes.length ? "Season Pass" : "Season Pass (early bird)", description: "", price: null, counterPrice: null, qty: null, perOrderMax: 6, channel: "both", entryAllDays: true, credits: {} }],
    }));

  return (
    <div className="flex flex-col gap-4">
      <Note>
        A season pass covers the whole event in one purchase. Tiers sell one at a time, top to bottom: <b>the next tier goes on sale when the one above it sells out</b>. Use this for an early-bird price with a limited quantity, followed by the regular price.
      </Note>

      {draft.passes.length === 0 && (
        <div className="rounded-[20px] border border-dashed border-line-strong bg-surface p-6 text-center">
          <p className="font-semibold">No season pass yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">Optional. Without one, people simply buy entry for the days they want.</p>
        </div>
      )}

      {draft.passes.map((p, i) => {
        const sold = soldOf(p);
        const soldOut = p.qty !== null && sold >= p.qty;
        return (
          <section key={p.key} className="rounded-[20px] border border-line bg-surface">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3 md:px-5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-tint text-sm font-semibold text-brand-ink">{i + 1}</span>
              <p className="min-w-0 flex-1 text-sm">
                <span className="font-semibold">Tier {i + 1}</span>
                <span className="text-muted">
                  {" · "}
                  {sold} sold{p.qty !== null && ` of ${p.qty}`}
                  {soldOut ? " · sold out" : i === 0 || draft.passes.slice(0, i).every((x) => x.qty !== null && soldOf(x) >= x.qty) ? " · on sale now" : " · waits for the tier above"}
                </span>
              </p>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move tier ${i + 1} up`} className="grid size-10 place-items-center rounded-lg hover:bg-field disabled:opacity-30">
                <ArrowUp className="size-4" />
              </button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === draft.passes.length - 1} aria-label={`Move tier ${i + 1} down`} className="grid size-10 place-items-center rounded-lg hover:bg-field disabled:opacity-30">
                <ArrowDown className="size-4" />
              </button>
            </div>

            <div className="grid gap-4 p-4 md:grid-cols-2 md:p-5">
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold">Name</span>
                  <input value={p.name} onChange={(e) => patch(p.key, { name: e.target.value.slice(0, 60) })} placeholder="Season Pass" className="h-11 rounded-xl border border-line-strong px-3.5 outline-none focus:border-brand" />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-sm font-semibold">Price</span>
                    <NumInput value={p.price} onChange={(price) => patch(p.key, { price })} label={`Tier ${i + 1} price`} prefix="₹" placeholder="Price" className={p.price === null ? "border-warn" : undefined} />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-sm font-semibold">Counter</span>
                    <NumInput value={p.counterPrice} onChange={(counterPrice) => patch(p.key, { counterPrice })} label={`Tier ${i + 1} counter price`} prefix="₹" placeholder="Same" />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-sm font-semibold">Quantity</span>
                    <NumInput value={p.qty} onChange={(qty) => patch(p.key, { qty: qty === null ? null : Math.min(9998, qty) })} label={`Tier ${i + 1} quantity`} placeholder="Unlimited" />
                  </label>
                </div>
                <p className="text-xs text-muted">Leave Counter blank to charge the same at the venue. Leave Quantity blank for unlimited (a tier below it would then never go on sale).</p>
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold">Sold where</span>
                  <Select value={p.channel} onChange={(val) => patch(p.key, { channel: val as SalesChannel })} className={selectCls}>
                    {CHANNELS.map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </Select>
                </label>
              </div>

              <div className="flex flex-col gap-1">
                <p className="text-sm font-semibold">What it includes</p>
                <Toggle label="Entry on all days" sub="The pass holder gets in every day of the event" on={p.entryAllDays} set={(entryAllDays) => patch(p.key, { entryAllDays })} />
                {addons.length === 0 ? (
                  <p className="py-2 text-sm text-muted">To bundle extras (a movie night, a ride), add them as add-ons under Days &amp; prices first.</p>
                ) : (
                  <ul>
                    {addons.map((a) => {
                      const n = p.credits[a.itemKey] ?? 0;
                      const set = (v: number) => patch(p.key, { credits: { ...p.credits, [a.itemKey]: Math.max(0, Math.min(20, v)) } });
                      return (
                        <li key={a.itemKey} className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-1.5 last:border-0">
                          <span className="min-w-0">
                            <span className="block truncate text-[15px] font-medium">{a.name || "Add-on"}</span>
                            <span className="block text-[13px] text-muted">{n === 0 ? "Not included" : `${n} included, usable on any day`}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            <button type="button" onClick={() => set(n - 1)} disabled={n === 0} aria-label={`One less ${a.name}`} className="grid size-10 place-items-center rounded-full border border-line-strong disabled:opacity-30">
                              <Minus className="size-4" />
                            </button>
                            <span className="w-7 text-center font-semibold tabular-nums" aria-live="polite">{n}</span>
                            <button type="button" onClick={() => set(n + 1)} disabled={n >= 20} aria-label={`One more ${a.name}`} className="grid size-10 place-items-center rounded-full border border-line-strong disabled:opacity-30">
                              <Plus className="size-4" />
                            </button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            <div className="border-t border-line px-4 py-2.5 md:px-5">
              {sold > 0 ? (
                <p className="text-xs text-muted">This tier has sales, so it can&apos;t be removed. To stop selling it, set its quantity to {sold}.</p>
              ) : (
                <button type="button" onClick={() => setDraft((d) => ({ ...d, passes: d.passes.filter((x) => x.key !== p.key) }))} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-danger hover:underline">
                  <Trash2 className="size-3.5" /> Remove this tier
                </button>
              )}
            </div>
          </section>
        );
      })}

      {draft.passes.length < 6 && (
        <Button variant="secondary" onClick={add} className="self-start">
          <Plus className="size-4" /> {draft.passes.length ? "Add another tier" : "Add a season pass"}
        </Button>
      )}
    </div>
  );
}
