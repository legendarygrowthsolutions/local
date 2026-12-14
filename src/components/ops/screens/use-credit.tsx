"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { OpsCardView, OpsUseCreditResult } from "@/contracts/festival";
import { describeOpsError, opsFetch, type OpsApiError } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { BigStepper, Card, CardFacts, ErrorNote, PanelButton, PayBlocked, ResultPanel, rupees, signal, TapCard, UnsureRetry } from "../ui";

/** Activity booth: each tap takes credits for this booth's item from the card; any it is short of are bought with its money. */
export function UseCreditScreen() {
  const { booth, path, canPay } = useOps();
  const [qty, setQty] = useState(1);
  const [done, setDone] = useState<{ card: OpsUseCreditResult; used: number } | null>(null);
  const [failed, setFailed] = useState<{ error: OpsApiError; card: OpsCardView | null } | null>(null);
  const use = useOpsAction<OpsUseCreditResult>();
  const item = booth?.name ?? "credit";

  const next = () => {
    setDone(null);
    setFailed(null);
    setQty(1);
    use.reset();
  };

  const take = (uid: string) => {
    if (!booth || !canPay) return;
    const n = qty;
    setDone(null);
    setFailed(null);
    use.run(
      path("cards", uid, "use-credit"),
      { boothId: booth.id, qty: n },
      {
        onSuccess: (card) => {
          signal("ok");
          setDone({ card, used: n });
          setQty(1);
        },
        onError: (error) => {
          signal("bad");
          setFailed({ error, card: null });
          // Show what the card does hold, so the guest can be told where to go.
          if (error.code === "no_credit") opsFetch<OpsCardView>(path("cards", uid)).then((card) => setFailed((f) => (f && f.error === error ? { error, card } : f))).catch(() => {});
        },
      },
    );
  };

  useCardReader({ card: () => toast.message("Sorting out the last card first"), block: true, enabled: use.unsure });

  // Keyboard: + / − or ↑ / ↓ change how many, 1–9 sets it. The tap is still the only way to take credits.
  const counting = !use.pending && !use.unsure;
  useShortcut({ keys: ["+", "ArrowUp"], label: "One more person", enabled: counting && qty < 20, run: () => setQty((q) => Math.min(20, q + 1)) });
  useShortcut({ keys: ["-", "ArrowDown"], label: "One fewer person", enabled: counting && qty > 1, run: () => setQty((q) => Math.max(1, q - 1)) });
  useShortcut({ keys: ["1", "2", "3", "4", "5", "6", "7", "8", "9"], label: "Set how many people (1–9)", enabled: counting, run: (k) => setQty(Number(k)) });

  if (!booth || booth.type !== "activity") return <ErrorNote error={new Error("Pick an activity booth at the top to use credits.")} />;
  const left = done ? done.card.credits.filter((c) => c.itemKey === booth.itemKey && c.validToday).reduce((s, c) => s + c.balance, 0) : 0;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      {use.unsure || (use.state.status === "pending" && use.state.attempts > 1) ? (
        <UnsureRetry action={use} what="the credit" />
      ) : (
        <>
          {done && (
            <ResultPanel tone="ok" title={`${done.used} × ${item} used`} sub={`${done.card.bought ? `${done.card.bought.qty} bought for ${rupees(done.card.bought.amount)} from the card's money · ${rupees(done.card.cash)} left · ` : `${left} credit${left === 1 ? "" : "s"} left · `}${done.card.card.holderName ?? ""}`.replace(/ · $/, "")}>
              <PanelButton shortcut={["Enter", "Escape"]} onClick={next}>OK</PanelButton>
            </ResultPanel>
          )}
          {failed && (
            <ResultPanel
              tone="bad"
              title={failed.error.code === "no_credit" ? `No ${item} credit` : failed.error.code === "card_not_found" ? "Card not issued" : "Not used"}
              sub={failed.error.code === "no_credit" ? noCreditText(failed.error) : describeOpsError(failed.error, "charge")}
            >
              {failed.card && (
                <>
                  <CardFacts card={failed.card} />
                  <p className="text-base">Money on card: <b>{rupees(failed.card.cash)}</b></p>
                  {failed.error.extra.shortBy !== undefined && <p className="text-base">Top up at least {rupees(Number(failed.error.extra.shortBy))} and tap again.</p>}
                </>
              )}
              <PanelButton shortcut={["Enter", "Escape"]} onClick={next}>OK</PanelButton>
            </ResultPanel>
          )}
          <PayBlocked />
          <TapCard title={`Tap card: ${qty} × ${item}`} onCard={take} disabled={use.pending || !canPay} disabledReason={use.pending ? "Checking…" : "Paused: no connection"} tone="dark" />
          <Card className="flex items-center justify-between gap-3">
            <span className="text-base font-semibold">How many people on this tap?</span>
            <BigStepper value={qty} min={1} max={20} onChange={setQty} label="credits" />
          </Card>
        </>
      )}
    </div>
  );
}

/** Why a tap took nothing: too few credits, and either nothing to buy here or not enough money to buy the rest. */
function noCreditText(error: OpsApiError): string {
  const available = Number(error.extra.available ?? 0);
  const have = available > 0 ? `Only ${available} credit${available === 1 ? "" : "s"} on this card` : "No credit on this card";
  if (error.extra.amount === undefined) return `${have}, and it can't be bought here. Nothing was taken.`;
  return `${have}. Buying ${Number(error.extra.toBuy)} needs ${rupees(Number(error.extra.amount))}, the card has ${rupees(Number(error.extra.balance))}. Nothing was taken.`;
}
