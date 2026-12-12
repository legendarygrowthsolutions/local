"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { OpsCardView, WalletMethod } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { isOpsError, opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { useOpsNav } from "../nav";
import { AmountPad, Card, ErrorNote, Field, MethodPicker, methodLabel, PanelButton, MemberTags, PayBlocked, ResultPanel, rupees, signal, TapCard, UnsureRetry } from "../ui";

/** Tap card → amount → method → confirm → new balance. */
export function TopupScreen({ uid: initialUid }: { uid?: string }) {
  const { path, state, can, canPay, booth } = useOps();
  const nav = useOpsNav();
  const [card, setCard] = useState<OpsCardView | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<WalletMethod>("cash");
  const [note, setNote] = useState("");
  const [done, setDone] = useState<{ card: OpsCardView; added: number; method: WalletMethod } | null>(null);
  const load = useMutation({ mutationFn: (uid: string) => opsFetch<OpsCardView>(path("cards", uid)), onSuccess: setCard, onError: () => signal("bad") });
  const topup = useOpsAction<OpsCardView>();
  const { mutate: loadCard } = load;

  const opened = useRef(false);
  useEffect(() => {
    if (initialUid && !opened.current) {
      opened.current = true;
      loadCard(initialUid);
    }
  }, [initialUid, loadCard]);

  const restart = (uid?: string) => {
    setCard(null);
    setDone(null);
    setAmount("");
    setMethod("cash");
    setNote("");
    topup.reset();
    load.reset();
    if (uid) loadCard(uid);
  };

  // On the amount step a second tap is ignored; on the success panel it starts the next top-up.
  useCardReader({
    card: (uid) => (done ? restart(uid) : toast.message("Finish or cancel this top-up first")),
    block: true,
    enabled: !!card || !!done,
  });

  const { minTopup, maxTopup, maxBalance } = state.wallet;
  const value = Number(amount || 0);
  const comp = method === "complimentary";
  const problem =
    value <= 0 ? null
    : value < minTopup ? `The smallest top-up is ${rupees(minTopup)}`
    : value > maxTopup ? `The largest top-up is ${rupees(maxTopup)}`
    : card && card.cash + value > maxBalance ? `A card can hold up to ${rupees(maxBalance)}. This one has room for ${rupees(Math.max(0, maxBalance - card.cash))}.`
    : comp && note.trim().length < 2 ? "Write why this is complimentary"
    : null;

  const confirm = () => {
    if (!card || value <= 0 || problem || !canPay) return;
    topup.run(
      path("cards", card.card.uid, "topup"),
      { amount: value, method, boothId: booth?.id ?? null, ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: (c) => {
          signal("ok");
          setDone({ card: c, added: value, method });
          setCard(null);
        },
        onError: () => signal("bad"),
      },
    );
  };

  const wrap = (children: React.ReactNode) => <div className="mx-auto flex max-w-md flex-col gap-4">{children}</div>;

  if (topup.unsure || (topup.state.status === "pending" && topup.state.attempts > 1)) return wrap(<UnsureRetry action={topup} what={`the ${rupees(value)} top-up`} />);

  if (done)
    return wrap(
      <ResultPanel tone="ok" title={`${rupees(done.added)} added`} sub={`${done.method === "complimentary" ? "Complimentary" : `Paid by ${methodLabel(done.method).toLowerCase()}`} · new balance`} big={rupees(done.card.cash)}>
        <p className="text-base"><span className="font-mono font-bold">{done.card.card.uid}</span>{done.card.card.holderName ? ` · ${done.card.card.holderName}` : ""}</p>
        <MemberTags tags={done.card.memberTags} onDark />
        <PanelButton autoFocus onClick={() => restart()}>Next card</PanelButton>
      </ResultPanel>,
    );

  if (!card) {
    const notFound = isOpsError(load.error, "card_not_found");
    return wrap(
      <>
        {load.error && notFound && (
          <ResultPanel tone="bad" title="Card not issued" sub={`${load.variables ?? "This card"} hasn't been issued for this event yet.`}>
            {can("issue_card") && <PanelButton onClick={() => nav.go({ tab: "issue", uid: load.variables })}>Issue this card</PanelButton>}
          </ResultPanel>
        )}
        {load.error && !notFound && <ErrorNote error={load.error} permission="lookup" />}
        <TapCard title="Tap card to top up" onCard={(uid) => loadCard(uid)} disabled={load.isPending} disabledReason="Reading card…" />
      </>,
    );
  }

  const usable = card.card.status === "active";
  return wrap(
    <>
      <Card className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{card.card.holderName ?? card.booking?.name ?? "Card"}</p>
          <p className="font-mono text-sm text-muted">{card.card.uid}</p>
          <MemberTags tags={card.memberTags} className="mt-1" />
        </div>
        <div className="text-right">
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Balance</p>
          <p className="font-display text-3xl font-extrabold tabular-nums">{rupees(card.cash)}</p>
        </div>
      </Card>
      {!usable ? (
        <ResultPanel tone="bad" title={card.card.status === "blocked" ? "Card is blocked" : "Card was replaced"} sub="It can't be topped up.">
          <PanelButton onClick={() => restart()}>Another card</PanelButton>
        </ResultPanel>
      ) : (
        <>
          <AmountPad value={amount} onChange={setAmount} autoFocus label="Amount to add" />
          <MethodPicker value={method} onChange={setMethod} allowComp={can("comp_topup")} />
          {comp && <Field label="Reason (required for complimentary)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Artist guest" />}
          {problem && <p role="alert" className="text-base font-semibold text-danger">{problem}</p>}
          {topup.error && <ErrorNote error={topup.error} permission={comp ? "comp_topup" : "topup"} />}
          <PayBlocked />
          <Button size="lg" block className="h-16 text-xl" loading={topup.pending} disabled={value <= 0 || !!problem || !canPay} onClick={confirm}>
            {value > 0 ? (comp ? `Add ${rupees(value)} free` : `Collect ${rupees(value)} ${methodLabel(method).toLowerCase()} and add`) : "Enter an amount"}
          </Button>
          <Button size="lg" block variant="secondary" disabled={topup.pending} onClick={() => restart()}>Cancel</Button>
        </>
      )}
    </>,
  );
}
