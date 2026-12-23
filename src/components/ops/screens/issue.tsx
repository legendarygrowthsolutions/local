"use client";

import { useMutation } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { entryOnCard, type EntryMode, type OpsBookingView, type OpsCardView, type OpsState } from "@/contracts/festival";
import { opsFetch } from "@/lib/ops/api";
import type { CartChange } from "@/lib/ops/cart";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { isMobile } from "@/lib/ops/lookup";
import { useFindGuest } from "@/lib/ops/use-find-guest";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { heldLine, loadableFor } from "@/lib/ops/tap";
import { GuestPicker } from "../boxoffice/parts";
import { useOpsNav } from "../nav";
import { BigStepper, Card, CardFacts, ErrorNote, Field, GuestEntry, GuestStrip, KeyButton, MethodPicker, PanelButton, PayBlocked, PriceChangeNotice, ResultPanel, rupees, SectionTitle, signal, TapCard, UnsureRetry, collectWords, usePayment } from "../ui";

/** What of this guest's can go on the card: add-ons, and entry when the event keeps entry on the card. */
const loadable = (g: OpsBookingView | null, s: OpsState) => loadableFor(g, s.entryMode ?? "qr");
const tenDigits = (p: string | undefined) => (isMobile(p) ? p : "");
const allPicked = (g: OpsBookingView | null, s: OpsState) => Object.fromEntries(loadable(g, s).map((a) => [a.id, a.remaining]));

/** Give a guest (or a walk-in) a card: tap the new card, choose what goes on it, collect, confirm. */
export function IssueScreen({ guest: initialGuest, uid: initialUid }: { guest?: OpsBookingView | null; uid?: string }) {
  const { path, state, can, canPay, booth } = useOps();
  const nav = useOpsNav();
  const fee = state.wallet.cardFee;

  const [guest, setGuest] = useState<OpsBookingView | null>(initialGuest ?? null);
  const [uid, setUid] = useState<string | null>(initialUid ?? null);
  const [picks, setPicks] = useState<Record<string, number>>(() => allPicked(initialGuest ?? null, state));
  const [amount, setAmount] = useState("");
  const pay = usePayment();
  const { method } = pay;
  const [name, setName] = useState(initialGuest?.name ?? "");
  const [phone, setPhone] = useState(tenDigits(initialGuest?.phone));
  const [note, setNote] = useState("");
  const [seenFee, setSeenFee] = useState(fee);
  const [done, setDone] = useState<OpsCardView | null>(null);
  const issue = useOpsAction<OpsCardView>();

  const adopt = (g: OpsBookingView | null) => {
    setGuest(g);
    setPicks(allPicked(g, state));
    setName(g?.name ?? "");
    setPhone(tenDigits(g?.phone));
  };
  // A ticket read, a booking ID or a mobile number. A number with no booking: a walk-in card for that number.
  const finder = useFindGuest({
    onGuest: adopt,
    // Only typed numbers get here, and the box for them shows only while no guest is picked.
    onNoBooking: (p) => {
      setPhone(p);
      toast.message(`No booking for ${p}. Issue a walk-in card for this number, or check the number.`);
    },
  });
  const refreshGuest = useMutation({ mutationFn: (bookingId: string) => opsFetch<OpsBookingView>(path("guests", bookingId)) });

  const restart = (g: OpsBookingView | null) => {
    adopt(g);
    finder.clear();
    setUid(null);
    setAmount("");
    pay.reset();
    setNote("");
    setDone(null);
    setSeenFee(state.wallet.cardFee);
    issue.reset();
  };

  // On the details step a stray tap or scan must not replace the card or guest being worked on.
  useCardReader({ card: () => toast.message(done ? "Choose what to do next first" : "Confirm or cancel this card first"), block: true, enabled: !!uid || !!done });

  // Keyboard on the details step: N / M / T jump to name, mobile and starting money; Enter issues, Esc cancels.
  const nameBox = useRef<HTMLInputElement>(null);
  const phoneBox = useRef<HTMLInputElement>(null);
  const moneyBox = useRef<HTMLInputElement>(null);
  const details = !!uid && !done && !issue.busy && !issue.unsure;
  useShortcut({ keys: ["n"], label: "Type the holder's name", enabled: details, run: () => nameBox.current?.focus() });
  useShortcut({ keys: ["m"], label: "Type the holder's mobile", enabled: details, run: () => phoneBox.current?.focus() });
  useShortcut({ keys: ["t"], label: "Type starting money", enabled: details, run: () => moneyBox.current?.focus() });

  const addons = loadable(guest, state);
  const mode: EntryMode = state.entryMode ?? "qr";
  const topup = Number(amount || 0);
  const comp = method === "complimentary";
  const collect = comp ? 0 : fee + topup;
  const needsMethod = fee > 0 || topup > 0;
  const { minTopup, maxTopup } = state.wallet;
  const problem =
    !isMobile(phone) ? "Enter the card holder's 10-digit mobile number. Every card belongs to a person."
    : topup > 0 && topup < minTopup ? `The smallest top-up is ${rupees(minTopup)}`
    : topup > maxTopup ? `The largest top-up is ${rupees(maxTopup)}`
    : comp && needsMethod && note.trim().length < 2 ? "Write why this is complimentary"
    : null;
  const splitTodo = pay.problem(collect);
  const feeChange: CartChange[] = useMemo(() => (uid && !done && seenFee !== fee ? [{ id: "card_fee", name: "Card fee", kind: "price", oldPrice: seenFee, newPrice: fee, oldQty: 1, newQty: 1 }] : []), [uid, done, seenFee, fee]);

  const confirm = () => {
    if (!uid || problem || splitTodo || !canPay || feeChange.length) return;
    const paid = pay.paid(collect);
    const loadCredits = addons.filter((a) => (picks[a.id] ?? 0) > 0).map((a) => ({ entitlementId: a.id, qty: Math.min(picks[a.id], a.remaining) }));
    issue.run(
      path("cards", "issue"),
      {
        uid,
        boothId: booth?.id ?? null,
        bookingId: guest?.id ?? null,
        ...(name.trim() ? { holderName: name.trim() } : {}),
        ...(phone ? { holderPhone: phone } : {}),
        ...(fee > 0 ? { feeMethod: paid.method } : {}),
        ...(loadCredits.length ? { loadCredits } : {}),
        ...(topup > 0 ? { topup: { amount: topup, method: paid.method } } : {}),
        ...(needsMethod && paid.cashPart != null ? { cashPart: paid.cashPart } : {}),
        expectedTotal: collect,
        version: state.version,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: (c) => {
          signal("ok");
          setDone(c);
        },
        onError: (e) => {
          signal("bad");
          if (e.code === "stale_catalog") toast.warning("The card fee or settings were just updated. Check the total and confirm again.");
        },
      },
    );
  };

  const wrap = (children: React.ReactNode) => <div className="mx-auto flex max-w-md flex-col gap-4">{children}</div>;

  if (issue.unsure || (issue.state.status === "pending" && issue.state.attempts > 1)) return wrap(<UnsureRetry action={issue} what="the new card" />);

  if (done)
    return wrap(
      <ResultPanel tone="ok" title="Card issued" sub="Balance on card" big={rupees(done.cash)}>
        <CardFacts card={done} />
        {collect > 0 && <p className="text-base font-semibold">Collected {collectWords(pay.paid(collect), collect)}</p>}
        {guest && (
          <PanelButton
            shortcut="a"
            loading={refreshGuest.isPending}
            onClick={() => refreshGuest.mutate(guest.id, { onSuccess: (g) => restart(g), onError: () => restart(guest) })}
          >
            Issue another card for this guest
          </PanelButton>
        )}
        <PanelButton autoFocus shortcut="Enter" onClick={() => (guest && nav.tabs.includes("scan") ? nav.go({ tab: "scan" }) : restart(null))}>Done</PanelButton>
      </ResultPanel>,
    );

  if (!uid)
    return wrap(
      <>
        {guest ? (
          <GuestStrip guest={guest} onClear={() => adopt(null)} />
        ) : (
          <Card className="text-base">
            <p className="font-semibold">Walk-in card (no booking)</p>
            <p className="text-muted">To link the card to a guest and load what they bought, scan their ticket or find them by booking ID or mobile number first.</p>
            <div className="mt-2">
              <GuestEntry shortcut="b" disabled={finder.pending} onFind={(q) => finder.find(q.value)} />
            </div>
          </Card>
        )}
        {!guest && finder.choices && <GuestPicker guests={finder.choices.guests} phone={finder.choices.phone} onPick={finder.pick} cards={state.cardsInUse} />}
        <TapCard
          title="Tap a new card"
          hint="Take a fresh card and hold it on the reader"
          onCard={(u) => {
            finder.clear();
            setUid(u);
            setSeenFee(state.wallet.cardFee);
          }}
          onTicket={(code) => finder.find(code)}
          disabled={finder.pending}
        />
      </>,
    );

  const exists = issue.error?.code === "card_exists";
  return wrap(
    <>
      <PriceChangeNotice changes={feeChange} total={collect} onConfirm={() => setSeenFee(fee)} onClear={() => restart(guest)} />
      {guest && <GuestStrip guest={guest} />}
      <Card className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted">New card</p>
          <p className="font-mono text-xl font-semibold">{uid}</p>
        </div>
        <KeyButton variant="secondary" className="h-12" shortcut="d" disabled={issue.pending} onClick={() => { setUid(null); issue.reset(); }}>Different card</KeyButton>
      </Card>

      {exists && (
        <ResultPanel tone="bad" title="Card already issued" sub={`${uid} is already in use at this event. Take a fresh card, or open this one.`}>
          {can("lookup") && <PanelButton shortcut="o" onClick={() => nav.go({ tab: "lookup", uid })}>Open that card</PanelButton>}
          <PanelButton onClick={() => { setUid(null); issue.reset(); }}>Tap a different card</PanelButton>
        </ResultPanel>
      )}

      {addons.length > 0 && (
        <Card>
          <SectionTitle>Put on this card</SectionTitle>
          <ul className="flex flex-col divide-y divide-line">
            {addons.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 text-base"><b className="block">{heldLine(a)}</b><span className="text-sm text-muted">{a.kind === "entry" ? `${a.label} · ` : ""}{a.remaining} not yet on a card</span></span>
                <BigStepper value={Math.min(picks[a.id] ?? 0, a.remaining)} max={a.remaining} onChange={(v) => setPicks((p) => ({ ...p, [a.id]: v }))} label={a.label} />
              </li>
            ))}
          </ul>
          {addons.some((a) => a.remaining > 1) && <p className="mt-2 text-sm text-muted">For a group, lower the numbers and issue another card for the rest.</p>}
          {mode === "both" && addons.some((a) => a.kind === "entry") && <p className="mt-2 text-sm text-muted">Entry put on the card can no longer be used with the ticket QR.</p>}
        </Card>
      )}
      {guest && addons.length === 0 && <p className="text-base text-muted">{entryOnCard(mode) ? "This guest has no entry or add-ons waiting to go on a card." : "This guest has no add-ons waiting to go on a card."}</p>}

      <Card className="flex flex-col gap-3">
        <SectionTitle>Starting money (optional)</SectionTitle>
        <div className="flex h-14 items-center rounded-2xl border border-line-strong px-4 focus-within:border-brand">
          <span className="text-2xl font-medium text-muted">₹</span>
          <input ref={moneyBox} aria-label="Starting top-up" inputMode="numeric" data-shortcuts="letters" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").replace(/^0+/, "").slice(0, 6))} placeholder="0" className="w-full bg-transparent pl-2 text-2xl font-semibold tabular-nums outline-none" />
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[0, 200, 500, 1000].map((c) => (
            <button key={c} type="button" onClick={() => setAmount(c ? String(c) : "")} className={`h-12 rounded-xl border-2 text-base font-semibold ${topup === c ? "border-brand bg-tint text-brand-ink" : "border-line-strong"}`}>{c ? `₹${c}` : "None"}</button>
          ))}
        </div>
        {fee > 0 && <p className="flex justify-between text-base"><span>Card fee</span><b>{rupees(fee)}</b></p>}
      </Card>

      {needsMethod && <MethodPicker pay={pay} total={collect} allowComp={can("comp_topup")} />}
      {needsMethod && comp && <Field label="Reason (required for complimentary)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />}

      <Card className="flex flex-col gap-3">
        <SectionTitle>Card holder</SectionTitle>
        <Field ref={nameBox} label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" />
        <Field ref={phoneBox} label="Mobile number (required)" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="off" />
        <p className="text-sm text-muted">The card is linked to this person by their number, so their member discounts apply on it.</p>
      </Card>

      {problem && <p role="alert" className="text-base font-semibold text-danger">{problem}</p>}
      {issue.error && !exists && <ErrorNote error={issue.error} permission={comp ? "comp_topup" : "issue_card"} />}
      <PayBlocked />
      <KeyButton size="lg" block className="h-16 text-xl" shortcut="Enter" loading={issue.pending} disabled={!!problem || !!splitTodo || !canPay || exists} onClick={confirm}>
        {collect > 0 ? `Collect ${splitTodo ? rupees(collect) : collectWords(pay.paid(collect), collect)} and issue` : "Issue card"}
      </KeyButton>
      <KeyButton size="lg" block variant="secondary" shortcut="Escape" shortcutLabel="Cancel this card" disabled={issue.pending} onClick={() => restart(guest)}>Cancel</KeyButton>
    </>,
  );
}
