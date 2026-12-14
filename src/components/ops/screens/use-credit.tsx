"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { entryOnCard, type OpsCardView, type OpsUseCreditResult } from "@/contracts/festival";
import { opsFetch, type OpsApiError } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { tapRefusal, tapSuccess, type TapWhere } from "@/lib/ops/tap";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { useOpsNav } from "../nav";
import { BigStepper, Card, CardFacts, ErrorNote, MemberTags, PanelButton, PayBlocked, ResultPanel, rupees, signal, TapCard, UnsureRetry } from "../ui";

/** How long a green result stays up before the screen is ready for the next guest on its own. */
const CLEAR_OK_MS = 4_000;

/**
 * The tap screen. At an entry gate (when entry is on the card) a tap takes today's entry for `qty` people;
 * at an event stall it takes `qty` of the stall's item. Either way it never waits for the operator between
 * guests: the result shows, clears itself, and the next tap is taken straight away. `uid` = a card read
 * before the screen was open, processed at once.
 */
export function UseCreditScreen({ uid }: { uid?: string } = {}) {
  const { booth, state } = useOps();
  const gate = booth?.type === "gate";
  if (!booth || !(booth.type === "activity" || gate)) return <ErrorNote error={new Error("Pick an entry gate or an event stall at the top to tap cards.")} />;
  if (gate && !entryOnCard(state.entryMode ?? "qr")) return <ErrorNote error={new Error("Entry at this event is by ticket QR. Use the Scan screen.")} />;
  if (!gate && !booth.itemKey) return <ErrorNote error={new Error(`${booth.name} has no item set up. Ask the event manager.`)} />;
  // Keyed on the booth, so switching booths starts again from that booth's default.
  return <TapScreen key={booth.id} uid={uid} />;
}

function TapScreen({ uid: initialUid }: { uid?: string }) {
  const { booth: maybeBooth, path, canPay, state } = useOps();
  const nav = useOpsNav();
  const booth = maybeBooth!;
  const gate = booth.type === "gate";
  const perTap = Math.min(20, Math.max(1, booth.creditsPerTap ?? 1));
  const today = state.sessions.find((s) => s.id === state.todaySessionId)?.label ?? null;
  const where: TapWhere & { itemKey: string | null } = { kind: gate ? "gate" : "stall", item: booth.name, todayLabel: today, itemKey: booth.itemKey };

  const [qty, setQty] = useState(perTap);
  const [done, setDone] = useState<{ card: OpsUseCreditResult; sent: number } | null>(null);
  const [failed, setFailed] = useState<{ error: OpsApiError; card: OpsCardView | null } | null>(null);
  const use = useOpsAction<OpsUseCreditResult>();
  const { reset: resetUse } = use;

  const clear = () => {
    setDone(null);
    setFailed(null);
    setQty(perTap);
    use.reset();
  };

  const take = (uid: string) => {
    if (!canPay) return;
    const n = qty;
    setDone(null);
    setFailed(null);
    const sent = use.run(
      path("cards", uid, "use-credit"),
      { boothId: booth.id, qty: n },
      {
        onSuccess: (card) => {
          signal("ok");
          setDone({ card, sent: n });
        },
        onError: (error) => {
          signal("bad");
          setFailed({ error, card: null });
          // Show what the card does hold, so the guest can be told where to go.
          if (error.code === "no_credit") opsFetch<OpsCardView>(path("cards", uid)).then((card) => setFailed((f) => (f && f.error === error ? { error, card } : f))).catch(() => {});
        },
      },
    );
    // Every tap starts the next one from the booth's default.
    if (sent) setQty(perTap);
  };

  // A card read before the screen opened: take it as soon as this device may.
  const opened = useRef(false);
  const takeRef = useRef(take);
  useEffect(() => {
    takeRef.current = take;
  });
  useEffect(() => {
    if (!initialUid || opened.current || !canPay) return;
    opened.current = true;
    takeRef.current(initialUid);
  }, [initialUid, canPay]);

  // Green clears itself for the next guest; the next tap clears it sooner. A refusal stays until the next tap or OK.
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => {
      setDone((d) => (d === done ? null : d));
      resetUse();
    }, CLEAR_OK_MS);
    return () => window.clearTimeout(t);
  }, [done, resetUse]);

  useCardReader({ card: () => toast.message("Sorting out the last card first"), block: true, enabled: use.unsure });

  // A ticket QR held to the reader here: at a gate that also scans QRs it goes to Scan; otherwise say why nothing happened.
  const onTicket = (code: string) => {
    if (gate && nav.tabs.includes("scan")) return nav.go({ tab: "scan", code });
    signal("bad");
    toast.error(gate ? "The ticket QR doesn't let anyone in here. Send the guest to the box office to put entry on a card." : "That's a ticket QR. Tap the guest's card instead.");
  };

  // Keyboard: + / − or ↑ / ↓ change how many, 1–9 sets it. The tap is still the only way to take credits.
  const counting = !use.pending && !use.unsure;
  const unit = gate ? "person" : "credit";
  useShortcut({ keys: ["+", "ArrowUp"], label: `One more ${unit}`, enabled: counting && qty < 20, run: () => setQty((q) => Math.min(20, q + 1)) });
  useShortcut({ keys: ["-", "ArrowDown"], label: `One fewer ${unit}`, enabled: counting && qty > 1, run: () => setQty((q) => Math.max(1, q - 1)) });
  useShortcut({ keys: ["1", "2", "3", "4", "5", "6", "7", "8", "9"], label: gate ? "Set how many people (1–9)" : "Set how many credits (1–9)", enabled: counting, run: (k) => setQty(Number(k)) });

  const ok = done && tapSuccess(done.card, where, done.sent);
  const no = failed && tapRefusal(failed.error, where);
  const bought = done?.card.bought;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      {use.unsure || (use.state.status === "pending" && use.state.attempts > 1) ? (
        <UnsureRetry action={use} what={gate ? "the entry" : "the credit"} />
      ) : (
        <>
          {done && ok && (
            <ResultPanel tone="ok" title={ok.title} sub={done.card.card.holderName ?? undefined}>
              <MemberTags tags={done.card.memberTags} onDark />
              {bought && <p className="text-lg font-semibold">{bought.qty} bought for {rupees(bought.amount)} from the card&apos;s money · {rupees(done.card.cash)} left</p>}
              <p className="text-lg font-semibold">{ok.left}</p>
              <PanelButton shortcut={["Enter", "Escape"]} onClick={clear}>Next</PanelButton>
            </ResultPanel>
          )}
          {failed && no && (
            <ResultPanel tone="bad" title={no.title} sub={no.sub}>
              {failed.card && (
                <>
                  <CardFacts card={failed.card} />
                  <p className="text-base">Money on card: <b>{rupees(failed.card.cash)}</b></p>
                  {failed.error.extra.shortBy !== undefined && <p className="text-base">Top up at least {rupees(Number(failed.error.extra.shortBy))} and tap again.</p>}
                </>
              )}
              <PanelButton shortcut={["Enter", "Escape"]} onClick={clear}>OK</PanelButton>
            </ResultPanel>
          )}
          <PayBlocked />
          {gate && !today && <p role="alert" className="rounded-2xl bg-warn-tint px-4 py-3 text-base font-semibold text-warn">The event isn&apos;t on today, so taps here will be refused.</p>}
          <TapCard
            title={gate ? (qty === 1 ? "Tap card to enter" : `Tap card: ${qty} people enter`) : `Tap card: ${qty} × ${booth.name}`}
            hint={gate ? `${today ?? "Today"} · hold the card on the reader` : booth.buyWhenShort ? "Credits it is short of are bought with the card's money" : "Hold the card on the reader"}
            onCard={take}
            onTicket={onTicket}
            disabled={use.pending || !canPay}
            disabledReason={use.pending ? "Checking…" : "Paused: no connection"}
            tone="dark"
          />
          <Card className="flex items-center justify-between gap-3">
            <span className="text-base font-semibold">{gate ? "People entering on this card" : "How many on this tap?"}</span>
            <BigStepper value={qty} min={1} max={20} onChange={setQty} label={gate ? "people" : "credits"} />
          </Card>
        </>
      )}
    </div>
  );
}
