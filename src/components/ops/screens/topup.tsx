"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Printer } from "lucide-react";
import type { KotMode, OpsCardView } from "@/contracts/festival";
import { isOpsError, opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { useOpsNav } from "../nav";
import { useReceiptPrinter, type ReceiptJob } from "../receipt";
import { AmountPad, Card, ErrorNote, Field, KeyButton, MethodPicker, collectWords, paidWords, PanelButton, MemberTags, PayBlocked, type Paid, ResultPanel, rupees, signal, TapCard, UnsureRetry, usePayment } from "../ui";

/** Tap card → amount → method → confirm → new balance. */
export function TopupScreen({ uid: initialUid }: { uid?: string }) {
  const { path, state, can, canPay, booth } = useOps();
  const nav = useOpsNav();
  const [card, setCard] = useState<OpsCardView | null>(null);
  const [amount, setAmount] = useState("");
  const pay = usePayment();
  const { method } = pay;
  const [note, setNote] = useState("");
  const [done, setDone] = useState<{ card: OpsCardView; added: number; paid: Paid; receipt: ReceiptJob } | null>(null);
  const load = useMutation({ mutationFn: (uid: string) => opsFetch<OpsCardView>(path("cards", uid)), onSuccess: setCard, onError: () => signal("bad") });
  const topup = useOpsAction<OpsCardView>();
  const { mutate: loadCard } = load;
  const receipt = useReceiptPrinter();
  /** Receipts for each addition: the booth's setting; with no booth chosen (a manager) the button is offered. */
  const receiptMode: KotMode = booth ? booth.receiptMode ?? "off" : "manual";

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
    pay.reset();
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
  const splitTodo = pay.problem(value);

  const confirm = () => {
    if (!card || value <= 0 || problem || splitTodo || !canPay) return;
    const paid = pay.paid(value);
    topup.run(
      path("cards", card.card.uid, "topup"),
      { amount: value, ...paid, boothId: booth?.id ?? null, ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: (c) => {
          signal("ok");
          const job = receiptFor(c, value, paid);
          setDone({ card: c, added: value, paid, receipt: job });
          setCard(null);
          // After the result has rendered, so the dialog doesn't open over a half-drawn screen.
          if (receiptMode === "auto") setTimeout(() => receipt.print(job), 60);
        },
        onError: () => signal("bad"),
      },
    );
  };

  /** What the guest's receipt says: one line, "Added to card", and the balance after. */
  const receiptFor = (c: OpsCardView, added: number, p: Paid): ReceiptJob => {
    const entry = c.recent.find((r) => r.type === "topup" || r.type === "comp_topup");
    return {
      title: "Recharge receipt",
      eventTitle: state.listing.title,
      boothName: booth?.name ?? null,
      staffName: state.me.name,
      at: entry?.createdAt ?? new Date().toISOString(),
      guest: { name: c.card.holderName ?? c.booking?.name ?? null, cardUid: c.card.uid },
      lines: [{ name: "Added to card", qty: 1, unitPrice: added }],
      total: p.method === "complimentary" ? 0 : added,
      method: p.method,
      cashPart: p.cashPart,
      balanceAfter: c.cash,
    };
  };

  const wrap = (children: React.ReactNode) => <div className="mx-auto flex max-w-md flex-col gap-4">{receipt.node}{children}</div>;

  if (topup.unsure || (topup.state.status === "pending" && topup.state.attempts > 1)) return wrap(<UnsureRetry action={topup} what={`the ${rupees(value)} top-up`} />);

  if (done)
    return wrap(
      <ResultPanel tone="ok" title={`${rupees(done.added)} added`} sub={`${done.paid.method === "complimentary" ? "Complimentary" : `Paid by ${paidWords(done.paid, done.added)}`} · new balance`} big={rupees(done.card.cash)}>
        <p className="text-base"><span className="font-mono font-semibold">{done.card.card.uid}</span>{done.card.card.holderName ? ` · ${done.card.card.holderName}` : ""}</p>
        <MemberTags tags={done.card.memberTags} onDark />
        {receiptMode !== "off" && (
          <PanelButton shortcut="p" onClick={() => receipt.print(done.receipt)}>
            <Printer className="size-5" /> {receiptMode === "auto" ? "Print again" : "Print receipt"}
          </PanelButton>
        )}
        <PanelButton autoFocus shortcut={["Enter", "n"]} onClick={() => restart()}>Next card</PanelButton>
      </ResultPanel>,
    );

  if (!card) {
    const notFound = isOpsError(load.error, "card_not_found");
    return wrap(
      <>
        {load.error && notFound && (
          <ResultPanel tone="bad" title="Card not issued" sub={`${load.variables ?? "This card"} hasn't been issued for this event yet.`}>
            {can("issue_card") && <PanelButton shortcut="i" onClick={() => nav.go({ tab: "issue", uid: load.variables })}>Issue this card</PanelButton>}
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
          <p className="truncate text-lg font-semibold">{card.card.holderName ?? card.booking?.name ?? "Card"}</p>
          <p className="font-mono text-sm text-muted">{card.card.uid}</p>
          <MemberTags tags={card.memberTags} className="mt-1" />
        </div>
        <div className="text-right">
          <p className="text-xs font-medium text-muted">Balance</p>
          <p className="text-3xl font-semibold tabular-nums">{rupees(card.cash)}</p>
        </div>
      </Card>
      {!usable ? (
        <ResultPanel tone="bad" title={card.card.status === "blocked" ? "Card is blocked" : "Card was replaced"} sub="It can't be topped up.">
          <PanelButton shortcut={["Enter", "Escape"]} onClick={() => restart()}>Another card</PanelButton>
        </ResultPanel>
      ) : (
        <>
          <AmountPad value={amount} onChange={setAmount} autoFocus label="Amount to add" />
          <MethodPicker pay={pay} total={value} allowComp={can("comp_topup")} />
          {comp && <Field label="Reason (required for complimentary)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Artist guest" />}
          {problem && <p role="alert" className="text-base font-semibold text-danger">{problem}</p>}
          {topup.error && <ErrorNote error={topup.error} permission={comp ? "comp_topup" : "topup"} />}
          <PayBlocked />
          <KeyButton size="lg" block className="h-16 text-xl" shortcut={value > 0 ? "Enter" : undefined} loading={topup.pending} disabled={value <= 0 || !!problem || !!splitTodo || !canPay} onClick={confirm}>
            {value > 0 ? (comp ? `Add ${rupees(value)} free` : splitTodo ? `Collect ${rupees(value)} and add` : `Collect ${collectWords(pay.paid(value), value)} and add`) : "Enter an amount"}
          </KeyButton>
          <KeyButton size="lg" block variant="secondary" shortcut="Escape" shortcutLabel="Cancel this top-up" disabled={topup.pending} onClick={() => restart()}>Cancel</KeyButton>
        </>
      )}
    </>,
  );
}
