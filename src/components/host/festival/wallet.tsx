"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { ENTRY_MODES, ENTRY_MODE_LABELS, entryOnCard, type EntryMode, type WalletConfig, type WalletPageConfig } from "@/contracts";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/host/ops-ui";
import { NumInput, Note, type Draft } from "./shared";

/** One plain line per way in. */
const ENTRY_MODE_ABOUT: Record<EntryMode, string> = {
  qr: "The entry gate scans the QR on each ticket and lets people in.",
  card: "Entry is a credit on the tap card, one per person per day. The box office puts it on the card and the entry gate taps the card.",
  both: "The gate scans a ticket QR or taps a card, whichever the guest has. Each entry works once, either way.",
};

type Props = {
  draft: Draft;
  setDraft: (fn: (d: Draft) => Draft) => void;
  /** The event's public balance page, absolute. */
  walletUrl: string | null;
  /** The event is live and public: the page can open at all. */
  walletPublic: boolean;
  /** Whether the balance page is switched on in what is saved (the link only works once it is). */
  savedPage: boolean;
};

/** How people get in, tap cards (on / off, the card fee and the top-up limits) and the public balance page. */
export function WalletSettings({ draft, setDraft, walletUrl, walletPublic, savedPage }: Props) {
  const w = draft.wallet;
  const page = draft.walletPage;
  const set = (patch: Partial<WalletConfig>) => setDraft((d) => ({ ...d, wallet: { ...d.wallet, ...patch } }));
  const setPage = (patch: Partial<WalletPageConfig>) => setDraft((d) => ({ ...d, walletPage: { ...d.walletPage, ...patch } }));
  const cardEntry = entryOnCard(draft.entryMode);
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
        Guests collect a tap card at the box office, add money at a recharge counter and tap to pay at food stalls. Add-ons they bought (a movie seat, a ride) and their entry can go on the same card.
      </Note>

      <section className="flex flex-col gap-1.5 rounded-[20px] border border-line bg-surface p-4 md:p-5">
        <span className="text-sm font-semibold">How people get in</span>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="How people get in">
          {ENTRY_MODES.map((mode) => (
            <button key={mode} type="button" role="radio" aria-checked={draft.entryMode === mode} onClick={() => setDraft((d) => ({ ...d, entryMode: mode }))} className={cn("flex flex-col items-start rounded-xl border px-3 py-2.5 text-left", draft.entryMode === mode ? "border-brand bg-tint" : "border-line-strong bg-surface")}>
              <span className="text-sm font-semibold">{ENTRY_MODE_LABELS[mode]}</span>
              <span className="text-xs text-muted">{ENTRY_MODE_ABOUT[mode]}</span>
            </button>
          ))}
        </div>
        {cardEntry && !w.enabled && <Note tone="warn">Entry on the tap card needs tap cards. Switch tap cards on below, or choose the ticket QR.</Note>}
      </section>

      <section className="rounded-[20px] border border-line bg-surface px-4 py-2 md:px-5">
        <Toggle label="Use tap cards at this event" sub={w.enabled ? "Staff can issue cards, top them up and charge them" : "Off: no cards. Staff still scan tickets and sell at the counter"} on={w.enabled} set={(enabled) => set({ enabled })} />
      </section>
      <section className="grid gap-4 rounded-[20px] border border-line bg-surface p-4 sm:grid-cols-2 md:p-5">
        {field("Card fee", "Charged once when a card is handed out. ₹0 means the card is free.", "cardFee", 10_000)}
        {field("Smallest top-up", "₹0 means any amount.", "minTopup", 100_000)}
        {field("Largest top-up", "The most that can be added in one go.", "maxTopup", 100_000)}
        {field("Most a card can hold", "A top-up that would go over this is refused.", "maxBalance", 1_000_000)}
      </section>

      <section className="rounded-[20px] border border-line bg-surface px-4 py-2 md:px-5">
        <Toggle label="Guests can check their balance online" sub={page.enabled ? "A page where guests type their mobile number to see what is on their cards" : "Off: guests ask at a counter"} on={page.enabled} set={(enabled) => setPage({ enabled })} disabled={!w.enabled} />
        {page.enabled && (
          <>
            <Toggle label="Ask for a login code (OTP)" sub={page.otp ? "Guests prove the number with a code, then see their name and every transaction too" : "Off: the number alone shows balances and credits only. No name, no transactions."} on={page.otp} set={(otp) => setPage({ otp })} disabled={!w.enabled} />
            {walletUrl && <PageLink url={walletUrl} why={!walletPublic ? "The page opens once the event is live and public." : !savedPage ? "The page opens once you save." : null} />}
          </>
        )}
        {!w.enabled && <p className="pb-2 text-xs text-muted">Switch tap cards on to offer this page.</p>}
      </section>

      <section className="rounded-[20px] border border-line bg-surface p-4 md:p-5">
        <p className="text-sm font-semibold">Money left on a card</p>
        <p className="mt-1 text-[15px]">Unspent balance is forfeited after the last day.</p>
        <p className="mt-1 text-sm text-muted">This is the only option for now. Tell guests up front, for example in the listing&apos;s “Things to know”, so nobody is surprised.</p>
      </section>
    </div>
  );
}

/** The balance page's address, to copy onto a poster or into a WhatsApp message. */
function PageLink({ url, why }: { url: string; why: string | null }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Long-press the link to copy it.");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 py-3">
      <p className="flex min-w-0 flex-1 basis-60 items-center gap-1.5 text-sm font-semibold">
        <a href={url} target="_blank" rel="noopener" className="truncate underline-offset-2 hover:underline">
          {url.replace(/^https?:\/\//, "")}
        </a>
        <ExternalLink className="size-3.5 shrink-0 text-muted" aria-hidden />
      </p>
      <Button type="button" size="sm" variant="secondary" onClick={copy} aria-live="polite">
        {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copied" : "Copy link"}
      </Button>
      {why && <p className="w-full text-xs text-muted">{why}</p>}
    </div>
  );
}
