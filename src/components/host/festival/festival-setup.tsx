"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChartColumn, ScanLine } from "lucide-react";
import { toast } from "sonner";
import type { FestivalSetup } from "@/contracts";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Booths } from "./booths";
import { DaysPrices } from "./days-prices";
import { Passes } from "./passes";
import { Staff } from "./staff";
import { WalletSettings } from "./wallet";
import { Note, Switch, draftFrom, festivalApi, inputFrom, type Draft } from "./shared";

const TABS = [
  { id: "prices", label: "Days & prices" },
  { id: "passes", label: "Season pass" },
  { id: "wallet", label: "Tap cards & wallet" },
  { id: "booths", label: "Booths & menus" },
  { id: "staff", label: "Staff" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** The first thing that would stop a save, in the host's words, and the tab it is on. */
function problem(d: Draft, s: FestivalSetup): { tab: Tab; message: string } | null {
  for (const item of d.items) {
    if (!item.name.trim()) return { tab: "prices", message: "One of the items has no name" };
    for (const day of s.sessions) {
      const c = item.cells[day.id];
      if (c?.on && c.price === null) return { tab: "prices", message: `Set the online price for ${item.name} on ${day.label} (type 0 if it is free)` };
    }
  }
  for (const [i, p] of d.passes.entries()) {
    if (!p.name.trim()) return { tab: "passes", message: `Tier ${i + 1} needs a name` };
    if (p.price === null) return { tab: "passes", message: `Set a price for ${p.name} (type 0 if it is free)` };
  }
  if (d.wallet.maxTopup < 1 || d.wallet.maxBalance < 1) return { tab: "wallet", message: "The largest top-up and the most a card can hold must be at least ₹1" };
  return null;
}

export function FestivalSetupScreen({ initial }: { initial: FestivalSetup }) {
  const [setup, setSetup] = useState(initial);
  const [draft, setDraftState] = useState(() => draftFrom(initial));
  const [tab, setTab] = useState<Tab>("prices");
  const [saving, setSaving] = useState(false);
  const setDraft = (fn: (d: Draft) => Draft) => setDraftState(fn);

  const saved = useMemo(() => JSON.stringify(inputFrom(draftFrom(setup), setup)), [setup]);
  const dirty = useMemo(() => JSON.stringify(inputFrom(draft, setup)) !== saved, [draft, setup, saved]);

  // Booths, menus and staff save as you go: take only their part, so unsaved prices stay on screen.
  const mergeLive = (next: FestivalSetup) => setSetup((s) => ({ ...s, booths: next.booths, staff: next.staff, listing: next.listing }));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = async () => {
    const p = problem(draft, setup);
    if (p) {
      setTab(p.tab);
      return toast.error(p.message);
    }
    setSaving(true);
    try {
      const next = await festivalApi.save(setup.listing.id, inputFrom(draft, setup));
      setSetup(next);
      setDraftState(draftFrom(next));
      toast.success(next.config.enabled ? "Saved. Staff devices pick up the new prices within a few seconds." : "Saved.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const discard = () => setDraftState(draftFrom(setup));

  const id = setup.listing.id;
  const live = setup.config.enabled;
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-5 px-4 py-6 md:px-8 md:py-8">
      <div className="flex flex-col gap-3">
        <Link href="/host/listings" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-4" /> Listings
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-brand-ink">Event tools</p>
            <h1 className="font-display text-[28px] font-bold leading-tight md:text-[32px]">{setup.listing.title}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {live ? (
              <Button asChild variant="secondary">
                <Link href={`/ops/${id}`} target="_blank">
                  <ScanLine className="size-4" /> Open staff portal
                </Link>
              </Button>
            ) : (
              <Button variant="secondary" disabled title="Switch Event tools on and save first">
                <ScanLine className="size-4" /> Open staff portal
              </Button>
            )}
            <Button asChild variant="secondary">
              <Link href={`/host/listings/${id}/festival/stats`}>
                <ChartColumn className="size-4" /> Stats
              </Link>
            </Button>
          </div>
        </div>

        <div className={cn("flex items-center gap-3 rounded-[20px] border p-4", draft.enabled ? "border-brand bg-tint" : "border-line bg-surface")}>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Event tools are {draft.enabled ? "on" : "off"}{draft.enabled !== live && <span className="font-normal text-muted"> · not saved yet</span>}</p>
            <p className="text-sm text-muted">
              {draft.enabled
                ? "Guests book entry per day with add-ons or a season pass, and your staff run gates, counters and stalls from the staff portal."
                : "Off: guests can't book per-day entry, add-ons or passes, and staff can't open the staff portal. Set up days and prices below, then switch this on. The listing's ordinary tickets are kept as they are."}
            </p>
          </div>
          <Switch on={draft.enabled} set={(enabled) => setDraft((d) => ({ ...d, enabled }))} label="Event tools" />
        </div>
      </div>

      <div className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0" role="tablist" aria-label="Event tools">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cn("-mb-px h-11 shrink-0 border-b-2 px-3 text-sm font-semibold transition-colors", tab === t.id ? "border-brand text-brand-ink" : "border-transparent text-muted hover:text-ink")}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="flex flex-col gap-4">
        {dirty && (tab === "booths" || tab === "staff") && <Note tone="warn">You have unsaved changes on another tab. Booths, menus and staff save as you go; prices, passes and wallet settings need Save.</Note>}
        {tab === "prices" && <DaysPrices setup={setup} draft={draft} setDraft={setDraft} />}
        {tab === "passes" && <Passes setup={setup} draft={draft} setDraft={setDraft} />}
        {tab === "wallet" && <WalletSettings draft={draft} setDraft={setDraft} />}
        {tab === "booths" && <Booths setup={setup} onSetup={mergeLive} />}
        {tab === "staff" && <Staff setup={setup} onSetup={mergeLive} />}
      </div>

      {dirty && (
        <div className="sticky bottom-[84px] z-30 flex items-center gap-3 rounded-2xl bg-feature px-4 py-3 text-white shadow-[0_12px_32px_-12px_rgb(12_35_38/0.6)] md:bottom-4" role="region" aria-label="Unsaved changes">
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">Unsaved changes</span>
            <span className="text-feature-muted max-sm:hidden"> · staff devices update a few seconds after you save</span>
          </p>
          <Button variant="ghost" size="sm" onClick={discard} disabled={saving} className="text-white hover:bg-white/10">
            Discard
          </Button>
          <Button variant="onDark" size="sm" onClick={save} loading={saving}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
