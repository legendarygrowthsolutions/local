"use client";

import type { WalletConfig } from "@/contracts";
import { Toggle } from "@/components/host/ops-ui";
import { NumInput, Note, type Draft } from "./shared";

/** Tap cards: on / off, the card fee and the top-up limits. */
export function WalletSettings({ draft, setDraft }: { draft: Draft; setDraft: (fn: (d: Draft) => Draft) => void }) {
  const w = draft.wallet;
  const set = (patch: Partial<WalletConfig>) => setDraft((d) => ({ ...d, wallet: { ...d.wallet, ...patch } }));
  const field = (label: string, hint: string, key: "cardFee" | "minTopup" | "maxTopup" | "maxBalance", max: number) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <NumInput value={w[key]} onChange={(v) => set({ [key]: v ?? 0 })} label={label} prefix="₹" max={max} disabled={!w.enabled} className="h-11" />
      <span className="text-xs text-muted">{hint}</span>
    </label>
  );
  return (
    <div className="flex flex-col gap-4">
      <Note>
        Guests collect a tap card at the help desk, add money at a top-up counter and tap to pay at food stalls. Add-ons they bought (a movie seat, a ride) can be put on the same card.
      </Note>
      <section className="rounded-[20px] border border-line bg-surface px-4 py-2 md:px-5">
        <Toggle label="Use tap cards at this event" sub={w.enabled ? "Staff can issue cards, top them up and charge them" : "Off: no cards. Staff still scan tickets and sell at the counter"} on={w.enabled} set={(enabled) => set({ enabled })} />
      </section>
      <section className="grid gap-4 rounded-[20px] border border-line bg-surface p-4 sm:grid-cols-2 md:p-5">
        {field("Card fee", "Charged once when a card is handed out. ₹0 means the card is free.", "cardFee", 10_000)}
        {field("Smallest top-up", "₹0 means any amount.", "minTopup", 100_000)}
        {field("Largest top-up", "The most that can be added in one go.", "maxTopup", 100_000)}
        {field("Most a card can hold", "A top-up that would go over this is refused.", "maxBalance", 1_000_000)}
      </section>
      <section className="rounded-[20px] border border-line bg-surface p-4 md:p-5">
        <p className="text-sm font-semibold">Money left on a card</p>
        <p className="mt-1 text-[15px]">Unspent balance is forfeited after the last day.</p>
        <p className="mt-1 text-sm text-muted">This is the only option for now. Tell guests up front, for example in the listing&apos;s “Things to know”, so nobody is surprised.</p>
      </section>
    </div>
  );
}
