"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ScanLine } from "lucide-react";
import { toast } from "sonner";
import { entryOnCard, type FestivalSetup } from "@/contracts";
import { setUnsaved } from "@/lib/unsaved-changes";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Booths } from "./booths";
import { DaysPrices } from "./days-prices";
import { GuestLists } from "./guest-lists";
import { Passes } from "./passes";
import { Staff } from "./staff";
import { WalletSettings } from "./wallet";
import { Note, Switch, draftFrom, festivalApi, groupLabel, inputFrom, passGroups, type Draft } from "./shared";
import { urlId } from "@/lib/url-id";

const TABS = [
  { id: "prices", label: "Days & prices" },
  { id: "passes", label: "Passes" },
  { id: "wallet", label: "Entry & tap cards" },
  { id: "booths", label: "Booths & menus" },
  { id: "staff", label: "Staff" },
  { id: "guests", label: "Guest lists" },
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
  for (const g of passGroups(d.passes))
    for (const [i, p] of g.passes.entries()) {
      if (!p.name.trim()) return { tab: "passes", message: `${groupLabel(g.group)}: tier ${i + 1} needs a name` };
      if (p.price === null) return { tab: "passes", message: `Set a price for ${p.name} (type 0 if it is free)` };
    }
  if (entryOnCard(d.entryMode) && !d.wallet.enabled) return { tab: "wallet", message: "Entry on the tap card needs tap cards. Switch tap cards on, or let people in by scanning the ticket QR." };
  if (d.wallet.maxTopup < 1 || d.wallet.maxBalance < 1) return { tab: "wallet", message: "The largest top-up and the most a card can hold must be at least ₹1" };
  return null;
}

/**
 * `walletUrl`: the event's public "check my balance" page (null when the listing has no public address); `walletPublic`: it can open (the event is live and public).
 * `memberTags`: the organiser's member tags (keys), offered when a pass gives tags.
 */
export function FestivalSetupScreen({ initial, adminView, walletUrl, walletPublic, memberTags }: { initial: FestivalSetup; adminView?: boolean; walletUrl: string | null; walletPublic: boolean; memberTags: string[] }) {
  const [setup, setSetup] = useState(initial);
  const [draft, setDraftState] = useState(() => draftFrom(initial));
  const [tab, setTab] = useState<Tab>("prices");
  const [saving, setSaving] = useState(false);
  const setDraft = (fn: (d: Draft) => Draft) => setDraftState(fn);

  const saved = useMemo(() => JSON.stringify(inputFrom(draftFrom(setup), setup)), [setup]);
  const dirty = useMemo(() => JSON.stringify(inputFrom(draft, setup)) !== saved, [draft, setup, saved]);

  // Booths, menus and staff save as you go: take only their part, so unsaved prices stay on screen.
  const mergeLive = (next: FestivalSetup) => setSetup((s) => ({ ...s, booths: next.booths, staff: next.staff, listing: next.listing }));

  // The workspace's tabs and event switcher ask before leaving unsaved prices, passes or wallet settings.
  useEffect(() => {
    setUnsaved("festival-setup", dirty ? "You have unsaved changes to prices, passes, entry or wallet settings. Leave without saving?" : null);
    return () => setUnsaved("festival-setup", null);
  }, [dirty]);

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
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-medium leading-tight">Event tools</h2>
            <p className="text-sm text-muted">Days and prices, passes, entry and tap cards, booths, staff and guest lists.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {live ? (
              <Button asChild variant="secondary">
                <Link href={`/ops/${urlId(id)}`} target="_blank">
                  <ScanLine className="size-4" /> Open staff portal
                </Link>
              </Button>
            ) : (
              <Button variant="secondary" disabled title="Switch Event tools on and save first">
                <ScanLine className="size-4" /> Open staff portal
              </Button>
            )}
          </div>
        </div>

        <div className={cn("flex items-center gap-3 rounded-[20px] border p-4", draft.enabled ? "border-brand bg-tint" : "border-line bg-surface")}>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Event tools are {draft.enabled ? "on" : "off"}{draft.enabled !== live && <span className="font-normal text-muted"> · not saved yet</span>}</p>
            <p className="text-sm text-muted">
              {draft.enabled
                ? "Guests book entry per day with add-ons or a pass, and your staff run entry gates, the box office, counters and stalls from the staff portal."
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
        {dirty && (tab === "booths" || tab === "staff" || tab === "guests") && <Note tone="warn">You have unsaved changes on another tab. Booths, menus, staff and guest lists save as you go; prices, passes, entry and wallet settings need Save.</Note>}
        {tab === "prices" && <DaysPrices setup={setup} draft={draft} setDraft={setDraft} />}
        {tab === "passes" && <Passes setup={setup} draft={draft} setDraft={setDraft} memberTags={memberTags} />}
        {tab === "wallet" && <WalletSettings draft={draft} setDraft={setDraft} walletUrl={walletUrl} walletPublic={walletPublic} savedPage={setup.config.walletPage?.enabled ?? false} />}
        {tab === "booths" && <Booths setup={setup} onSetup={mergeLive} />}
        {tab === "staff" && <Staff setup={setup} onSetup={mergeLive} adminView={adminView} />}
        {tab === "guests" && <GuestLists listingId={id} />}
      </div>

      {dirty && (
        <div className="sticky bottom-[84px] z-30 flex items-center gap-3 rounded-2xl bg-feature px-4 py-3 text-white shadow-lift md:bottom-4" role="region" aria-label="Unsaved changes">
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
