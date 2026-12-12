"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { OpsCardView } from "@/contracts/festival";
import { describeOpsError, opsFetch, type OpsApiError } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { BigStepper, Card, CardFacts, ErrorNote, PanelButton, PayBlocked, ResultPanel, rupees, signal, TapCard, UnsureRetry } from "../ui";

/** Activity booth: each tap takes credits for this booth's item from the card. Never money. */
export function UseCreditScreen() {
  const { booth, path, canPay } = useOps();
  const [qty, setQty] = useState(1);
  const [done, setDone] = useState<{ card: OpsCardView; used: number } | null>(null);
  const [failed, setFailed] = useState<{ error: OpsApiError; card: OpsCardView | null } | null>(null);
  const use = useOpsAction<OpsCardView>();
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

  if (!booth || booth.type !== "activity") return <ErrorNote error={new Error("Pick an activity booth at the top to use credits.")} />;
  const left = done ? done.card.credits.filter((c) => c.itemKey === booth.itemKey && c.validToday).reduce((s, c) => s + c.balance, 0) : 0;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      {use.unsure || (use.state.status === "pending" && use.state.attempts > 1) ? (
        <UnsureRetry action={use} what="the credit" />
      ) : (
        <>
          {done && (
            <ResultPanel tone="ok" title={`${done.used} × ${item} used`} sub={`${left} left on this card${done.card.card.holderName ? ` · ${done.card.card.holderName}` : ""}`}>
              <PanelButton onClick={next}>OK</PanelButton>
            </ResultPanel>
          )}
          {failed && (
            <ResultPanel
              tone="bad"
              title={failed.error.code === "no_credit" ? `No ${item} credit` : failed.error.code === "card_not_found" ? "Card not issued" : "Not used"}
              sub={failed.error.code === "no_credit" ? (Number(failed.error.extra.available ?? 0) > 0 ? `Only ${Number(failed.error.extra.available)} on this card. Nothing was taken.` : "Nothing was taken. This card holds:") : describeOpsError(failed.error, "charge")}
            >
              {failed.card && (
                <>
                  <CardFacts card={failed.card} />
                  <p className="text-base">Money on card: <b>{rupees(failed.card.cash)}</b> (can&apos;t be used here)</p>
                  {failed.card.credits.every((c) => c.balance <= 0) && <p className="text-base">No activity credits at all. They can buy one at the help desk.</p>}
                </>
              )}
              <PanelButton onClick={next}>OK</PanelButton>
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
