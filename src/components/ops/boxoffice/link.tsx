"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { OpsBookingView, OpsCardSummary, OpsCardView } from "@/contracts/festival";
import { isOpsError, opsFetch } from "@/lib/ops/api";
import { allPicks, classifyTap, creditPicks, dropBooking, isPhone, issueTotal, linkReceiptLines, loadable, pickedCount, type Holding, type Picks, type ReceiptLine, type TappedCard } from "@/lib/ops/boxoffice";
import type { CartChange } from "@/lib/ops/cart";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { BigStepper, Card, ErrorNote, Field, KeyButton, MethodPicker, PanelButton, PayBlocked, PriceChangeNotice, ResultPanel, rupees, SectionTitle, signal, TapCard, UnsureRetry, collectWords, usePayment, type Paid } from "../ui";
import { CardNow } from "./parts";

export interface LinkDone {
  card: OpsCardView;
  /** issued = a new card; loaded = credits put on a card they had; topped = money added; viewed = nothing to do, shown as it is. */
  kind: "issued" | "loaded" | "topped" | "viewed";
  collected: number;
  /** How `collected` was paid; null when nothing was. */
  paid: Paid | null;
  lines: ReceiptLine[];
  note: string | null;
}

type View =
  | { kind: "setup" }
  | { kind: "issue"; uid: string; seenFee: number }
  | { kind: "topup"; card: OpsCardView; loaded: ReceiptLine[] }
  | { kind: "refused"; tapped: Exclude<TappedCard, { kind: "new" } | { kind: "own" }> | { kind: "wallet_off"; uid: string } };

const loadedLines = (lines: Holding[], picks: Picks) => {
  const sent = new Map(creditPicks(picks, lines).map((p) => [p.entitlementId, p.qty]));
  return lines.filter((l) => sent.has(l.id)).map((l) => ({ label: l.label, dayLabel: l.dayLabel, qty: sent.get(l.id)! }));
};

/**
 * Step 4: tap a card and put on it what the guest bought (and money). A fresh card is issued to them
 * (`cards/issue`, card fee as on the Issue screen); a card they already hold gets the credits
 * (`load-credits`) and, as its own confirmed step, money (`topup`). Quantities can be lowered first, so a
 * group can split across cards: tap one, then come back and tap the next for the rest.
 */
export function LinkPanel({ guest, walkIn, knownCards, initialUid, onLinked, onTicket, onBack }: {
  guest: OpsBookingView | null;
  walkIn: { name: string; phone: string } | null;
  /** Cards a number search found that no booking carries (a returning walk-in): treated as theirs. */
  knownCards: OpsCardSummary[];
  initialUid?: string;
  onLinked: (d: LinkDone) => void;
  onTicket: (code: string) => void;
  onBack: () => void;
}) {
  const { path, state, can, canPay, booth } = useOps();
  const fee = state.wallet.cardFee;
  const lines = useMemo(() => loadable(guest, state.entryMode), [guest, state.entryMode]);
  const [picks, setPicks] = useState<Picks>(() => allPicks(lines));
  const [amount, setAmount] = useState("");
  const pay = usePayment();
  const { method } = pay;
  const [note, setNote] = useState("");
  const [holderPhone, setHolderPhone] = useState(() => (guest ? (isPhone(guest.phone) ? guest.phone : "") : walkIn?.phone ?? ""));
  const [holderName, setHolderName] = useState(() => guest?.name ?? walkIn?.name ?? "");
  const [view, setView] = useState<View>({ kind: "setup" });
  const lookup = useMutation({ mutationFn: (uid: string) => opsFetch<OpsCardView>(path("cards", uid)) });
  const issue = useOpsAction<OpsCardView>();
  const load = useOpsAction<OpsCardView>();
  const topup = useOpsAction<OpsCardView>();
  const busy = issue.busy || load.busy || topup.busy || lookup.isPending;

  const money = state.wallet.enabled && can("topup");
  const value = Number(amount || 0);
  const comp = method === "complimentary";
  const count = pickedCount(picks, lines);
  const { minTopup, maxTopup, maxBalance } = state.wallet;
  const moneyProblem =
    value > 0 && value < minTopup ? `The smallest amount to add is ${rupees(minTopup)}`
    : value > maxTopup ? `The largest amount to add at once is ${rupees(maxTopup)}`
    : null;
  /** A new card's holder: the booking's number, or one typed here. */
  const needPhone = !guest || !isPhone(guest.phone) || issue.error?.code === "phone_required";
  const owner = guest ?? (knownCards.length ? { bookingIds: [], cards: knownCards } : null);

  const issueCollect = issueTotal(fee, value, method);
  const issueProblem =
    needPhone && !isPhone(holderPhone) ? "Enter the card holder's 10-digit mobile number. Every card belongs to a person."
    : moneyProblem ? moneyProblem
    : comp && (fee > 0 || value > 0) && note.trim().length < 2 ? "Write why this is complimentary"
    : null;

  const runIssue = (uid: string) => {
    if (issueProblem || pay.problem(issueCollect) || !canPay) return;
    const credits = creditPicks(picks, lines);
    const loaded = loadedLines(lines, picks);
    const collected = issueCollect;
    const paid = pay.paid(collected);
    const sentNote = note.trim() || null;
    issue.run(
      path("cards", "issue"),
      {
        uid,
        boothId: booth?.id ?? null,
        bookingId: guest?.id ?? null,
        ...(holderName.trim() ? { holderName: holderName.trim() } : {}),
        ...(isPhone(holderPhone) ? { holderPhone } : {}),
        ...(fee > 0 ? { feeMethod: paid.method } : {}),
        ...(credits.length ? { loadCredits: credits } : {}),
        ...(value > 0 ? { topup: { amount: value, method: paid.method } } : {}),
        ...(paid.cashPart != null && (fee > 0 || value > 0) ? { cashPart: paid.cashPart } : {}),
        expectedTotal: collected,
        version: state.version,
        ...(sentNote ? { note: sentNote } : {}),
      },
      {
        onSuccess: (c) => {
          signal("ok");
          onLinked({ card: c, kind: "issued", collected, paid: fee > 0 || value > 0 ? paid : null, lines: linkReceiptLines({ fee, topup: value, loaded, comp: paid.method === "complimentary" }), note: sentNote });
        },
        onError: (e) => {
          signal("bad");
          if (e.code === "stale_catalog") toast.warning("The card fee or settings were just updated. Check the total and confirm again.");
          unpaid(e);
        },
      },
    );
  };

  /** A booking that still owes money can't load: take its lines off, so the rest can go on the card. */
  const unpaid = (e: { code: string; extra: Record<string, unknown> }) => {
    const id = e.extra.bookingId;
    if (e.code !== "payment_due" || typeof id !== "string") return;
    setPicks((p) => dropBooking(p, lines, id));
    toast.message("The unpaid booking's items were taken off. Tap again to put the rest on the card.");
  };

  const afterLoad = (card: OpsCardView, loaded: ReceiptLine[]) => {
    if (money && value > 0) setView({ kind: "topup", card, loaded });
    else onLinked({ card, kind: loaded.length ? "loaded" : "viewed", collected: 0, paid: null, lines: loaded, note: null });
  };

  const runLoad = (card: OpsCardView) => {
    const credits = creditPicks(picks, lines);
    const loaded: ReceiptLine[] = loadedLines(lines, picks).map((l) => ({ name: `${l.label} · ${l.dayLabel ?? "any day"} (on card)`, qty: l.qty, unitPrice: 0 }));
    // Nothing picked: no request (the API wants at least one line).
    if (!credits.length) return afterLoad(card, []);
    load.run(path("cards", card.card.uid, "load-credits"), { credits, boothId: booth?.id ?? null }, {
      onSuccess: (c) => {
        signal("ok");
        afterLoad(c, loaded);
      },
      onError: (e) => {
        signal("bad");
        unpaid(e);
      },
    });
  };

  const runTopup = (card: OpsCardView, loaded: ReceiptLine[]) => {
    if (value <= 0 || moneyProblem || pay.problem(value) || !canPay || (comp && note.trim().length < 2)) return;
    const paid = pay.paid(value);
    const sentNote = note.trim() || null;
    topup.run(path("cards", card.card.uid, "topup"), { amount: value, ...paid, boothId: booth?.id ?? null, ...(sentNote ? { note: sentNote } : {}) }, {
      onSuccess: (c) => {
        signal("ok");
        onLinked({ card: c, kind: "topped", collected: paid.method === "complimentary" ? 0 : value, paid, lines: [...loaded, { name: "Added to card", qty: 1, unitPrice: paid.method === "complimentary" ? 0 : value }], note: sentNote });
      },
      onError: () => signal("bad"),
    });
  };

  const decide = (t: TappedCard) => {
    issue.reset();
    load.reset();
    topup.reset();
    if (t.kind === "new") {
      if (!state.wallet.enabled) return setView({ kind: "refused", tapped: { kind: "wallet_off", uid: t.uid } });
      setView({ kind: "issue", uid: t.uid, seenFee: fee });
      // Nothing to collect and nothing missing: issue on the tap. Otherwise the operator confirms the total first.
      if (issueCollect === 0 && fee === 0 && value === 0 && !issueProblem) runIssue(t.uid);
      return;
    }
    if (t.kind === "own") {
      setView({ kind: "setup" });
      return runLoad(t.card);
    }
    signal("bad");
    setView({ kind: "refused", tapped: t });
  };

  const tap = (uid: string) => {
    if (busy) return void toast.message("Wait: the last card isn't finished");
    lookup.mutate(uid, {
      onSuccess: (card) => decide(classifyTap(uid, card, owner)),
      onError: (e) => (isOpsError(e, "card_not_found") ? decide({ kind: "new", uid }) : signal("bad")),
    });
  };

  // Opened by a card tapped on another step: that tap is the card to link.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !initialUid) return;
    opened.current = true;
    tap(initialUid);
  });

  // On a confirm or refusal view a stray tap or scan must not replace the card being worked on.
  useCardReader({ card: () => toast.message("Confirm or cancel this card first"), ticket: () => toast.message("Confirm or cancel this card first"), block: true, enabled: view.kind !== "setup" });

  const moneyBox = useRef<HTMLInputElement>(null);
  useShortcut({ keys: ["t"], label: "Type money to add", enabled: money && view.kind !== "refused" && !busy, run: () => moneyBox.current?.focus() });

  const toSetup = () => {
    issue.reset();
    load.reset();
    topup.reset();
    lookup.reset();
    setView({ kind: "setup" });
  };

  const unsure = [issue, load, topup].find((a) => a.unsure || (a.state.status === "pending" && a.state.attempts > 1));
  if (unsure) return <div className="mx-auto w-full max-w-md"><UnsureRetry action={unsure} what={unsure === topup ? `the ${rupees(value)} top-up` : "the card"} /></div>;

  const moneyField = money && (
    <Card className="flex flex-col gap-3">
      <SectionTitle>Money on the card (optional)</SectionTitle>
      <div className="flex h-14 items-center rounded-2xl border border-line-strong px-4 focus-within:border-brand">
        <span className="text-2xl font-medium text-muted">₹</span>
        <input ref={moneyBox} aria-label="Money to add" inputMode="numeric" data-shortcuts="letters" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").replace(/^0+/, "").slice(0, 6))} placeholder="0" className="w-full bg-transparent pl-2 text-2xl font-semibold tabular-nums outline-none" />
      </div>
      <div className="grid grid-cols-4 gap-2">
        {[0, 200, 500, 1000].map((c) => (
          <button key={c} type="button" onClick={() => setAmount(c ? String(c) : "")} className={`h-12 rounded-xl border-2 text-base font-semibold ${value === c ? "border-brand bg-tint text-brand-ink" : "border-line-strong"}`}>{c ? `₹${c}` : "None"}</button>
        ))}
      </div>
      {moneyProblem && <p role="alert" className="text-base font-semibold text-danger">{moneyProblem}</p>}
    </Card>
  );

  if (view.kind === "refused") {
    const t = view.tapped;
    const title = t.kind === "wallet_off" ? "Cards are off" : t.kind === "other" ? "Someone else's card" : t.status === "blocked" ? "Card is blocked" : "Card was replaced";
    const sub =
      t.kind === "wallet_off" ? "Tap cards aren't switched on for this event, so a new card can't be issued."
      : t.kind === "other" ? `Card ${t.uid} belongs to ${t.name ?? "another guest"}. Take a fresh card, or one of this guest's own.`
      : t.status === "blocked" ? `Card ${t.uid} is blocked. Take a fresh card.`
      : `Card ${t.uid} was replaced. Take a fresh card, or their new one.`;
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <ResultPanel tone="bad" title={title} sub={sub}>
          <PanelButton autoFocus shortcut={["Enter", "Escape"]} onClick={toSetup}>Tap a different card</PanelButton>
        </ResultPanel>
      </div>
    );
  }

  if (view.kind === "issue") {
    const feeChange: CartChange[] = view.seenFee !== fee ? [{ id: "card_fee", name: "Card fee", kind: "price", oldPrice: view.seenFee, newPrice: fee, oldQty: 1, newQty: 1 }] : [];
    const takesMoney = fee > 0 || value > 0;
    const picked = loadedLines(lines, picks);
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <PriceChangeNotice changes={feeChange} total={issueCollect} onConfirm={() => setView({ ...view, seenFee: fee })} onClear={toSetup} />
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted">New card</p>
            <p className="font-mono text-xl font-semibold">{view.uid}</p>
          </div>
          <KeyButton variant="secondary" className="h-12" shortcut="d" disabled={issue.pending} onClick={toSetup}>Different card</KeyButton>
        </Card>
        <Card>
          <SectionTitle>Goes on this card</SectionTitle>
          <ul className="flex flex-col gap-1 text-base">
            {picked.map((l) => <li key={l.label + l.dayLabel} className="flex justify-between gap-3"><span className="min-w-0">{l.qty} × {l.label} · {l.dayLabel ?? "any day"}</span><span className="shrink-0 text-muted">paid</span></li>)}
            {value > 0 && <li className="flex justify-between gap-3"><span>Money</span><b className="tabular-nums">{rupees(value)}</b></li>}
            {fee > 0 && <li className="flex justify-between gap-3"><span>Card fee</span><b className="tabular-nums">{rupees(fee)}</b></li>}
            {picked.length === 0 && value === 0 && fee === 0 && <li className="text-muted">An empty card linked to this person.</li>}
          </ul>
        </Card>
        {needPhone && (
          <Card className="flex flex-col gap-3">
            <SectionTitle>Card holder</SectionTitle>
            <Field label="Mobile number (required)" value={holderPhone} onChange={(e) => setHolderPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="off" autoFocus={!isPhone(holderPhone)} />
            <Field label="Name" value={holderName} onChange={(e) => setHolderName(e.target.value)} maxLength={80} autoComplete="off" />
            <p className="text-sm text-muted">Every card belongs to a person: their number links it to them.</p>
          </Card>
        )}
        {takesMoney && <MethodPicker pay={pay} total={issueCollect} allowComp={can("comp_topup")} />}
        {takesMoney && comp && <Field label="Reason (required for complimentary)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />}
        {issueProblem && <p role="alert" className="text-base font-semibold text-danger">{issueProblem}</p>}
        {issue.error && <ErrorNote error={issue.error} permission={comp ? "comp_topup" : "issue_card"} />}
        <PayBlocked />
        <KeyButton size="lg" block className="h-16 text-xl" shortcut="Enter" loading={issue.pending} disabled={!!issueProblem || !!pay.problem(issueCollect) || !canPay || feeChange.length > 0} onClick={() => runIssue(view.uid)}>
          {issueCollect > 0 ? `Collect ${pay.problem(issueCollect) ? rupees(issueCollect) : collectWords(pay.paid(issueCollect), issueCollect)} and issue` : "Issue card"}
        </KeyButton>
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" shortcutLabel="Cancel this card" disabled={issue.pending} onClick={toSetup}>Cancel</KeyButton>
      </div>
    );
  }

  if (view.kind === "topup") {
    const done = () => onLinked({ card: view.card, kind: view.loaded.length ? "loaded" : "viewed", collected: 0, paid: null, lines: view.loaded, note: null });
    const room = Math.max(0, maxBalance - view.card.cash);
    const problem = moneyProblem ?? (value > room ? `A card can hold up to ${rupees(maxBalance)}. This one has room for ${rupees(room)}.` : comp && note.trim().length < 2 ? "Write why this is complimentary" : null);
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <ResultPanel tone="ok" title={view.loaded.length ? "Credits on the card" : `Card ${view.card.card.uid}`} sub="Now add the money" big={rupees(view.card.cash)}>
          <CardNow card={view.card} />
        </ResultPanel>
        {moneyField}
        <MethodPicker pay={pay} total={value} allowComp={can("comp_topup")} />
        {comp && <Field label="Reason (required for complimentary)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />}
        {problem && <p role="alert" className="text-base font-semibold text-danger">{problem}</p>}
        {topup.error && <ErrorNote error={topup.error} permission={comp ? "comp_topup" : "topup"} />}
        <PayBlocked />
        <KeyButton size="lg" block className="h-16 text-xl" shortcut={value > 0 ? "Enter" : undefined} loading={topup.pending} disabled={value <= 0 || !!problem || !!pay.problem(value) || !canPay} onClick={() => runTopup(view.card, view.loaded)}>
          {value > 0 ? (comp ? `Add ${rupees(value)} free` : `Collect ${pay.problem(value) ? rupees(value) : collectWords(pay.paid(value), value)} and add`) : "Enter an amount"}
        </KeyButton>
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" shortcutLabel="Don't add money" disabled={topup.pending} onClick={done}>Don&apos;t add money</KeyButton>
      </div>
    );
  }

  const qrEntry = guest && state.entryMode === "qr" && guest.entries.some((e) => e.remaining > 0);
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
      <div className="flex min-w-0 flex-col gap-3">
        {lines.length > 0 ? (
          <Card>
            <SectionTitle>Put on the card ({count} of {lines.reduce((s, l) => s + l.remaining, 0)})</SectionTitle>
            <ul className="flex flex-col divide-y divide-line">
              {lines.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 text-base"><b className="block [overflow-wrap:anywhere]">{l.label} · {l.dayLabel ?? "any day"}</b><span className="text-sm text-muted">{l.kind === "entry" ? "Entry" : "Add-on"} · {l.remaining} not on a card yet</span></span>
                  <BigStepper value={Math.min(picks[l.id] ?? 0, l.remaining)} max={l.remaining} onChange={(v) => setPicks((p) => ({ ...p, [l.id]: v }))} label={l.label} />
                </li>
              ))}
            </ul>
            {lines.some((l) => l.remaining > 1) && <p className="mt-2 text-sm text-muted">Everything goes on one card. For a group on separate cards, lower the numbers, tap a card, then tap the next card for the rest.</p>}
          </Card>
        ) : (
          <p className="rounded-2xl bg-field px-4 py-3 text-base font-semibold">{guest ? "Nothing bought is waiting to go on a card." : "A walk-in card: money only."}</p>
        )}
        {qrEntry && <p className="rounded-2xl bg-field px-4 py-3 text-base">Entry stays on the ticket QR at this event: the gate scans it.</p>}
        {guest && guest.amountDue > 0 && <p className="rounded-2xl bg-danger-tint px-4 py-3 text-base font-semibold text-danger">{rupees(guest.amountDue)} still to pay on a booking. What it holds can&apos;t go on a card until it is paid.</p>}
        {moneyField}
        {state.wallet.enabled && !can("topup") && <p className="text-sm text-muted">Adding money needs the &quot;Top up cards&quot; permission.</p>}
        {fee > 0 && <p className="text-base text-muted">A new card costs {rupees(fee)}. You confirm the total after the tap.</p>}
      </div>
      <div className="flex flex-col gap-3">
        <TapCard title="Tap the card" hint="A new card, or one they already have" onCard={tap} onTicket={(code) => (busy ? toast.message("Wait: the last card isn't finished") : onTicket(code))} disabled={busy} disabledReason={lookup.isPending ? "Reading card…" : "Putting it on the card…"} />
        {lookup.error && !isOpsError(lookup.error, "card_not_found") && <ErrorNote error={lookup.error} permission="issue_card" />}
        {load.error && <ErrorNote error={load.error} permission="issue_card" />}
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" shortcutLabel="Back" disabled={busy} onClick={onBack}>Back</KeyButton>
      </div>
    </div>
  );
}
