"use client";

import Link from "next/link";
import { useState } from "react";
import { Select } from "@/components/ui/select";
import { ArrowDown, ArrowUp, Minus, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { FestivalSetup, SalesChannel } from "@/contracts";
import { tagKey, tagLabel } from "@/lib/discounts/engine";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/host/ops-ui";
import { CHANNELS, NumInput, Note, PASS_GROUP, groupLabel, newItemKey, passGroups, selectCls, sectionsOf, takenKeys, SectionField, type Draft, type DraftPass } from "./shared";
import { urlId } from "@/lib/url-id";

type Props = { setup: FestivalSetup; draft: Draft; setDraft: (fn: (d: Draft) => Draft) => void; memberTags: string[] };

/** Passes and their tiers would go over this in one event (the contract's limit). */
const MAX_PASSES = 6;
const MAX_TAGS = 5;

const newPass = (group: string, name: string): DraftPass => ({ key: `new-${Date.now()}`, group, name, description: "", price: null, counterPrice: null, qty: null, perOrderMax: 6, channel: "both", featured: false, section: "", entryAllDays: true, credits: {}, tags: [] });

/**
 * Passes, by product. Tiers of one product (same group) sell one at a time, in order; separate products sell
 * side by side. A pass's product is fixed once it is saved.
 */
export function Passes({ setup, draft, setDraft, memberTags }: Props) {
  const addons = draft.items.filter((i) => i.kind === "addon");
  const groups = passGroups(draft.passes);
  const soldOf = (p: DraftPass) => setup.passes.find((x) => x.id === p.id)?.sold ?? 0;
  const patch = (key: string, p: Partial<DraftPass>) => setDraft((d) => ({ ...d, passes: d.passes.map((x) => (x.key === key ? { ...x, ...p } : x)) }));
  /** Swap a tier with the one above or below it in its own product. */
  const move = (p: DraftPass, by: -1 | 1) =>
    setDraft((d) => {
      const tiers = d.passes.filter((x) => x.group === p.group);
      const other = tiers[tiers.findIndex((x) => x.key === p.key) + by];
      if (!other) return d;
      const passes = [...d.passes];
      const i = passes.findIndex((x) => x.key === p.key);
      const j = passes.findIndex((x) => x.key === other.key);
      [passes[i], passes[j]] = [passes[j], passes[i]];
      return { ...d, passes };
    });
  /** A new tier goes at the end of its product. */
  const addTier = (group: string) =>
    setDraft((d) => {
      const last = d.passes.map((x) => x.group).lastIndexOf(group);
      const name = last < 0 ? "Season Pass (early bird)" : d.passes[last].name.replace(/\s*\(.*\)$/, "");
      const passes = [...d.passes];
      passes.splice(last < 0 ? passes.length : last + 1, 0, newPass(group, name));
      return { ...d, passes };
    });

  const [separate, setSeparate] = useState<string | null>(null);
  const addSeparate = () => {
    const name = (separate ?? "").trim();
    if (!name) return toast.error("Give the pass a name, like “Event Membership”");
    setDraft((d) => ({ ...d, passes: [...d.passes, newPass(newItemKey(name, takenKeys(d), "pass"), name)] }));
    setSeparate(null);
  };
  const full = draft.passes.length >= MAX_PASSES;

  return (
    <div className="flex flex-col gap-4">
      <Note>
        A pass covers the whole event in one purchase. A pass can have tiers that sell one at a time, top to bottom: <b>the next tier goes on sale when the one above it sells out</b> (an early-bird price with a limited quantity, then the regular price). Separate passes, like a Season Pass and an Event Membership, are sold side by side.
      </Note>

      {draft.passes.length === 0 && (
        <div className="rounded-[20px] border border-dashed border-line-strong bg-surface p-6 text-center">
          <p className="font-semibold">No pass yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">Optional. Without one, people simply buy entry for the days they want.</p>
        </div>
      )}

      {groups.map((g) => (
        <div key={g.group} className="flex flex-col gap-3">
          {groups.length > 1 && (
            <div className="flex flex-wrap items-baseline gap-x-2 px-1">
              <h2 className="text-lg font-semibold">{groupLabel(g.group)}</h2>
              <span className="text-sm text-muted">{g.passes.length === 1 ? "one tier" : `${g.passes.length} tiers, sold in order`} · on sale alongside the other passes</span>
            </div>
          )}
          {g.passes.map((p, i) => {
            const sold = soldOf(p);
            const soldOut = p.qty !== null && sold >= p.qty;
            const tierName = `${groupLabel(g.group)} tier ${i + 1}`;
            return (
              <section key={p.key} className="rounded-[20px] border border-line bg-surface">
                <div className="flex items-center gap-2 border-b border-line px-4 py-3 md:px-5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-tint text-sm font-semibold text-brand-ink">{i + 1}</span>
                  <p className="min-w-0 flex-1 text-sm">
                    <span className="font-semibold">Tier {i + 1}</span>
                    <span className="text-muted">
                      {" · "}
                      {sold} sold{p.qty !== null && ` of ${p.qty}`}
                      {soldOut ? " · sold out" : i === 0 || g.passes.slice(0, i).every((x) => x.qty !== null && soldOf(x) >= x.qty) ? " · on sale now" : " · waits for the tier above"}
                    </span>
                  </p>
                  <button type="button" onClick={() => move(p, -1)} disabled={i === 0} aria-label={`Move ${tierName} up`} className="grid size-10 place-items-center rounded-lg hover:bg-field disabled:opacity-30">
                    <ArrowUp className="size-4" />
                  </button>
                  <button type="button" onClick={() => move(p, 1)} disabled={i === g.passes.length - 1} aria-label={`Move ${tierName} down`} className="grid size-10 place-items-center rounded-lg hover:bg-field disabled:opacity-30">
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
                        <NumInput value={p.price} onChange={(price) => patch(p.key, { price })} label={`${tierName} price`} prefix="₹" placeholder="Price" className={p.price === null ? "border-warn" : undefined} />
                      </label>
                      <label className="flex min-w-0 flex-col gap-1.5">
                        <span className="text-sm font-semibold">Counter</span>
                        <NumInput value={p.counterPrice} onChange={(counterPrice) => patch(p.key, { counterPrice })} label={`${tierName} counter price`} prefix="₹" placeholder="Same" />
                      </label>
                      <label className="flex min-w-0 flex-col gap-1.5">
                        <span className="text-sm font-semibold">Quantity</span>
                        <NumInput value={p.qty} onChange={(qty) => patch(p.key, { qty: qty === null ? null : Math.min(9998, qty) })} label={`${tierName} quantity`} placeholder="Unlimited" />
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

                  <Toggle label="Featured" sub="Shown first and highlighted in the ticket list guests see" on={p.featured} set={(featured) => patch(p.key, { featured })} />
                  <SectionField value={p.section} set={(section) => patch(p.key, { section })} known={sectionsOf(draft)} />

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
                    <PassTags tags={p.tags} set={(tags) => patch(p.key, { tags })} known={memberTags} listingId={setup.listing.id} label={tierName} />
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
        </div>
      ))}

      {full ? (
        <p className="text-sm text-muted">An event can have up to {MAX_PASSES} passes and tiers in all.</p>
      ) : draft.passes.length === 0 ? (
        <Button variant="secondary" onClick={() => addTier(PASS_GROUP)} className="self-start">
          <Plus className="size-4" /> Add a season pass
        </Button>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <Button key={g.group} variant="secondary" onClick={() => addTier(g.group)}>
                <Plus className="size-4" /> Another tier of {groupLabel(g.group)}
              </Button>
            ))}
            {separate === null && (
              <Button variant="secondary" onClick={() => setSeparate("")}>
                <Plus className="size-4" /> A separate pass (sold side by side)
              </Button>
            )}
          </div>
          {separate !== null && (
            <form onSubmit={(e) => {
                e.preventDefault();
                addSeparate();
              }} className="flex flex-col gap-2 rounded-[20px] border border-line bg-surface p-4 md:p-5">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">Name of the new pass</span>
                <input value={separate} onChange={(e) => setSeparate(e.target.value.slice(0, 60))} placeholder="e.g. Event Membership" autoFocus className="h-11 rounded-xl border border-line-strong px-3.5 outline-none focus:border-brand" />
              </label>
              <p className="text-xs text-muted">It goes on sale next to your other passes, not after them. You can give it tiers of its own later.</p>
              <div className="flex gap-2">
                <Button type="submit" size="sm">Add pass</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSeparate(null)}>Cancel</Button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/** Member tags the buyer gets with the pass: the organiser's own tags to pick from, or a new one typed in. */
function PassTags({ tags, set, known, listingId, label }: { tags: string[]; set: (tags: string[]) => void; known: string[]; listingId: string; label: string }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const key = tagKey(raw);
    if (key.length < 2) return toast.error("A tag needs at least 2 letters");
    if (tags.includes(key)) return setText("");
    if (tags.length >= MAX_TAGS) return toast.error(`A pass can give up to ${MAX_TAGS} tags`);
    set([...tags, key]);
    setText("");
  };
  const suggestions = known.filter((t) => !tags.includes(t));
  return (
    <div className="flex flex-col gap-2 pt-3">
      <p className="text-sm font-semibold">Member tags given with this pass</p>
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <li key={t} className="inline-flex h-8 items-center gap-1 rounded-full bg-tint pl-3 pr-1 text-sm font-medium text-brand-ink">
              {tagLabel(t)}
              <button type="button" onClick={() => set(tags.filter((x) => x !== t))} aria-label={`${label}: stop giving ${tagLabel(t)}`} className="grid size-6 place-items-center rounded-full hover:bg-surface">
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {tags.length < MAX_TAGS && (
        <>
          <div className="flex items-center gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, 30))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (text.trim()) add(text);
                }
              }}
              placeholder="e.g. VIP"
              aria-label={`${label}: new member tag`}
              className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong px-2.5 text-[15px] outline-none focus:border-brand"
            />
            <Button type="button" size="sm" variant="soft" className="h-10" onClick={() => add(text)} disabled={!text.trim()}>
              <Plus className="size-4" /> Add
            </Button>
          </div>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {suggestions.slice(0, 8).map((t) => (
                <button key={t} type="button" onClick={() => add(t)} className="inline-flex h-8 items-center gap-1 rounded-full border border-line-strong px-2.5 text-[13px] font-medium hover:bg-field">
                  <Plus className="size-3.5" /> {tagLabel(t)}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <p className="text-xs text-muted">
        Buyers get these tags on their number when the booking is confirmed. Every discount rule for a tag then applies to them, for example 50% off at the food stalls for VIP.{" "}
        <Link href={`/host/listings/${urlId(listingId)}/discounts`} target="_blank" className="font-semibold text-brand-ink underline-offset-2 hover:underline">
          Set up discounts
        </Link>
      </p>
    </div>
  );
}
