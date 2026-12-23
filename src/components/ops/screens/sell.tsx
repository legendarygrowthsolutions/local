"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, CreditCard, X } from "lucide-react";
import type { OpsBookingView, OpsSaleItem, OpsSellResult } from "@/contracts/festival";
import type { OpsApiError } from "@/lib/ops/api";
import { priceSale, saleThings, type PricedThing } from "@/lib/ops/cart";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { isMobile } from "@/lib/ops/lookup";
import { useFindGuest } from "@/lib/ops/use-find-guest";
import { Kbd, roveArrows, useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { usePricedCart } from "@/lib/ops/use-priced-cart";
import { audienceLabel, bestDiscount, ruleValueLabel } from "@/lib/discounts/engine";
import { cn } from "@/lib/utils";
import { GuestPicker } from "../boxoffice/parts";
import { useOpsNav } from "../nav";
import { BigStepper, Card, ErrorNote, Field, GuestEntry, GuestStrip, KeyButton, ManualEntry, MethodPicker, PanelButton, PayBlocked, PriceChangeNotice, ResultPanel, rupees, SectionTitle, signal, UnsureRetry, TotalBar, collectWords, usePayment } from "../ui";

/** The guest's working card: add-ons they buy go straight onto it (a phone-less walk-in can't have them loaded later). */
const cardOf = (g: OpsBookingView | null | undefined) => g?.cards.find((c) => c.status === "active")?.uid ?? null;
const KIND: Record<OpsSaleItem["kind"], string> = { entry: "Entry", addon: "Add-on", pass: "Pass" };

/** A refused order carries the cart rule that failed in `issues[0]`; its message is already in plain words. */
function saleError(e: OpsApiError) {
  const first = (e.extra.issues as { message?: string }[] | undefined)?.[0]?.message;
  return e.code === "bad_request" && first ? new Error(first) : e;
}

/** Counter sale: entry for walk-ins, add-ons for someone already inside, passes. Counter prices. */
export function SellScreen({ guest: initialGuest }: { guest?: OpsBookingView | null }) {
  const { path, state, can, canPay, booth } = useOps();
  const nav = useOpsNav();
  const things = useMemo(() => saleThings(state), [state]);
  const cart = usePricedCart(things);
  const [guest, setGuest] = useState<OpsBookingView | null>(initialGuest ?? null);
  const [name, setName] = useState(initialGuest?.name ?? "");
  const [phone, setPhone] = useState(initialGuest?.phone ?? "");
  const pay = usePayment();
  const { method } = pay;
  const [note, setNote] = useState("");
  const [cardUid, setCardUid] = useState<string | null>(cardOf(initialGuest));
  const [otherDays, setOtherDays] = useState(false);
  const [done, setDone] = useState<(OpsSellResult & { askedCard: string | null }) | null>(null);
  const sell = useOpsAction<OpsSellResult>();

  const adopt = (g: OpsBookingView | null) => {
    setGuest(g);
    setName(g?.name ?? "");
    setPhone(g?.phone ?? "");
    setCardUid(cardOf(g));
  };
  // A ticket read, a booking ID or a mobile number. A number with no booking: a walk-in sale to that number.
  const finder = useFindGuest({
    onGuest: adopt,
    // Only typed numbers get here, and the box for them shows only while no guest is picked.
    onNoBooking: (p) => {
      setPhone(p);
      toast.message(`No booking for ${p}. Selling to them as a walk-in.`);
    },
  });

  // Same rules and total as the server: priceFestivalCart on channel "counter", at the server's clock.
  const priced = useMemo(() => priceSale(state, cart.qty, guest, new Date(state.serverTime)), [state, cart.qty, guest]);
  const comp = method === "complimentary";
  // The organiser's ticket discounts apply here too. The screen can apply the ones for everyone; a member's
  // discount comes back from the server (it knows the buyer's tags) for one confirmation.
  const open = comp ? null : bestDiscount(state.ticketDiscounts, priced.total, { target: "tickets", listingId: state.listing.id, hostId: state.hostId });
  const orderKey = JSON.stringify([priced.lines.map((l) => [l.ticketTypeId, l.qty]), guest?.id ?? phone, method, state.version]);
  const [offer, setOffer] = useState<{ key: string; name: string; amount: number; was: number; total: number; tags: string[] } | null>(null);
  const member = offer && offer.key === orderKey ? offer : null;
  const discount = member ?? (open ? { name: open.name, amount: open.amount } : null);
  const collect = comp ? 0 : member ? member.total : Math.round((priced.total - (open?.amount ?? 0)) * 100) / 100;
  const memberRules = state.ticketDiscounts.filter((r) => r.audience === "tag");
  const hasAddon = priced.lines.some((l) => l.kind === "addon" || l.kind === "pass");
  const canCard = hasAddon;
  const problem =
    cart.isEmpty ? null
    : !priced.ok ? priced.messages[0]
    : !guest && !isMobile(phone) ? "Enter the customer's 10-digit mobile number"
    : comp && note.trim().length < 2 ? "Write why this is complimentary"
    : null;

  const splitTodo = pay.problem(collect);

  useCardReader({
    card: (uid) => {
      if (done || sell.busy) return void toast.message("Finish this sale first");
      setCardUid(uid);
      toast.success(`Add-ons will go on card ${uid}`);
    },
    ticket: (code) => (done || sell.busy ? toast.message("Finish this sale first") : finder.find(code)),
    block: true,
  });

  // Keyboard: 1–9 add one of the items in the order shown, − / Backspace takes one off the last added,
  // O shows other days, N / M jump to the name / mobile boxes. Enter, Delete and the method letters sit on their controls.
  const isTodayItem = (i: OpsSaleItem) => i.kind === "pass" || i.sessionId === null || i.sessionId === state.todaySessionId;
  const shown = [...state.saleItems.filter(isTodayItem), ...(otherDays ? state.saleItems.filter((i) => !isTodayItem(i)) : [])];
  const keyed = shown.map((i) => things.find((t) => t.id === i.ticketTypeId)!).filter((t) => t && t.max > 0).slice(0, 9);
  const keyOf = (id: string) => {
    const n = keyed.findIndex((t) => t.id === id);
    return n < 0 ? null : String(n + 1);
  };
  const editing = !done && !sell.busy && !sell.unsure;
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const phoneBox = useRef<HTMLInputElement>(null);
  useShortcut({
    keys: keyed.map((_, n) => String(n + 1)),
    labels: Object.fromEntries(keyed.map((t, n) => [String(n + 1), `Add ${t.name}`])),
    enabled: editing,
    run: (k) => {
      const t = keyed[Number(k) - 1];
      if (!t || (cart.qty[t.id] ?? 0) >= t.max) return;
      cart.set(t, (cart.qty[t.id] ?? 0) + 1);
      setLastAdded(t.id);
    },
  });
  useShortcut({
    keys: ["-", "Backspace"],
    label: "Take one off the last item added",
    enabled: editing && !cart.isEmpty,
    run: () => {
      const id = lastAdded && cart.qty[lastAdded] ? lastAdded : Object.keys(cart.qty).filter((k) => cart.qty[k] > 0).pop();
      const t = things.find((x) => x.id === id);
      if (t) cart.set(t, (cart.qty[t.id] ?? 0) - 1);
    },
  });
  useShortcut({ keys: ["o"], label: otherDays ? "Hide other days" : "Show other days", enabled: editing && state.saleItems.some((i) => !isTodayItem(i)), run: () => setOtherDays((o) => !o) });
  useShortcut({ keys: ["n"], label: "Type the customer's name", enabled: editing && !guest, run: () => nameBox.current?.focus() });
  useShortcut({ keys: ["m"], label: "Type the customer's mobile", enabled: editing && !guest, run: () => phoneBox.current?.focus() });

  const restart = (g: OpsBookingView | null) => {
    cart.clear();
    adopt(g);
    finder.clear();
    pay.reset();
    setNote("");
    setDone(null);
    setOffer(null);
    sell.reset();
  };

  const confirm = () => {
    if (cart.isEmpty || problem || splitTodo || !canPay || cart.changes.length) return;
    const askedCard = canCard ? cardUid : null;
    sell.run(
      path("sell"),
      {
        boothId: booth?.id ?? null,
        bookingId: guest?.id ?? null,
        // For an existing guest the server takes the name and phone from their booking.
        ...(!guest ? { customer: { name: name.trim(), phone } } : {}),
        lines: priced.lines.map((l) => ({ ticketTypeId: l.ticketTypeId, qty: l.qty })),
        ...pay.paid(collect),
        ...(askedCard ? { cardUid: askedCard } : {}),
        expectedTotal: collect,
        version: state.version,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: (r) => {
          signal("ok");
          setDone({ ...r, askedCard });
        },
        onError: (e) => {
          signal("bad");
          if (e.code === "discount_applies") {
            const d = (e.extra.discount ?? {}) as { name?: string; amount?: number };
            setOffer({ key: orderKey, name: d.name ?? "Member discount", amount: Number(d.amount ?? 0), was: Number(e.extra.was ?? collect), total: Number(e.extra.total ?? collect), tags: (e.extra.memberTags as string[] | undefined) ?? [] });
            sell.reset();
          } else if (e.code === "stale_catalog") toast.warning("Prices were just updated. Check the new total and confirm again.");
        },
      },
    );
  };

  if (sell.unsure || (sell.state.status === "pending" && sell.state.attempts > 1)) return <div className="mx-auto max-w-md"><UnsureRetry action={sell} what={`the ${rupees(collect)} sale`} /></div>;

  if (done)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <ResultPanel tone="ok" title="Sold" sub={`${done.booking.name} · booking ${done.code}`} big={done.total > 0 ? rupees(done.total) : "Free"}>
          <p className="text-base font-semibold">{done.total > 0 ? `Collected ${collectWords(pay.paid(done.total), done.total)}` : "Complimentary: nothing collected"}</p>
          {done.askedCard && !done.card && (
            <p className="rounded-xl bg-surface px-3 py-2 text-base font-semibold text-danger">Card {done.askedCard} isn&apos;t issued for this event, so the add-ons were NOT put on it. Issue a card for this guest now and load them.</p>
          )}
          {done.card && <p className="text-base">Add-ons are on card <span className="font-mono font-semibold">{done.card.card.uid}</span></p>}
          {can("issue_card") && state.wallet.enabled && !done.card && <PanelButton shortcut="i" onClick={() => nav.go({ tab: "issue", guest: done.booking })}>Issue a card for this guest</PanelButton>}
          {nav.tabs.includes("scan") && <PanelButton shortcut="a" onClick={() => nav.go({ tab: "scan", code: done.code })}>Admit this guest</PanelButton>}
          <PanelButton autoFocus shortcut={["Enter", "n"]} onClick={() => restart(null)}>New sale</PanelButton>
        </ResultPanel>
      </div>
    );

  const todays = state.saleItems.filter(isTodayItem);
  const others = state.saleItems.filter((i) => !isTodayItem(i));
  const thing = (i: OpsSaleItem) => things.find((t) => t.id === i.ticketTypeId)!;

  const renderItem = (i: OpsSaleItem) => {
    const t: PricedThing = thing(i);
    const n = cart.qty[t.id] ?? 0;
    const soldOut = t.max <= 0;
    return (
      <li key={i.ticketTypeId} className={cn("flex min-w-0 items-center justify-between gap-2 rounded-2xl border-2 p-3", n ? "border-brand bg-tint" : "border-line bg-surface", soldOut && "opacity-60")}>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted">{KIND[i.kind]}</p>
          <p className="text-lg font-semibold leading-tight [overflow-wrap:anywhere]">{keyOf(t.id) && <Kbd k={keyOf(t.id)!} className="mr-1.5 align-[2px]" />}{t.name}</p>
          <p className="text-lg font-semibold tabular-nums">{rupees(t.price)} {soldOut ? <span className="text-sm font-semibold text-danger">Sold out</span> : t.max < 10 ? <span className="text-sm font-semibold text-warn">{t.max} left</span> : null}</p>
        </div>
        <BigStepper value={n} max={t.max} onChange={(v) => cart.set(t, v)} label={t.name} />
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[1fr_400px] lg:items-start">
      <PriceChangeNotice changes={cart.changes} total={collect} onConfirm={cart.acceptChanges} onClear={() => restart(guest)} />
      <div className="flex min-w-0 flex-col gap-3">
        {guest ? (
          <GuestStrip guest={guest} onClear={() => adopt(null)} />
        ) : (
          <Card className="text-base">
            <p><b>New walk-in.</b> <span className="text-muted">Selling to someone who already has a ticket? Scan it, or find them by booking ID or mobile number.</span></p>
            <GuestEntry shortcut="b" disabled={finder.pending} onFind={(q) => finder.find(q.value)} />
          </Card>
        )}
        {!guest && finder.choices && <GuestPicker guests={finder.choices.guests} phone={finder.choices.phone} onPick={finder.pick} cards={state.cardsInUse} />}
        <SectionTitle>{state.todaySessionId ? "Today" : "On sale"}</SectionTitle>
        {todays.length === 0 && <Card className="text-base text-muted">Nothing is on sale at the counter for today.</Card>}
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" onKeyDown={roveArrows}>{todays.map(renderItem)}</ul>
        {others.length > 0 && (
          <>
            <button type="button" aria-expanded={otherDays} onClick={() => setOtherDays((o) => !o)} className="flex h-12 items-center justify-between rounded-xl bg-field px-4 text-base font-semibold">
              <span>Other days ({others.length}) <Kbd k="o" className="ml-1" /></span> <ChevronDown className={cn("size-5 transition-transform", otherDays && "rotate-180")} />
            </button>
            {otherDays && <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" onKeyDown={roveArrows}>{others.map(renderItem)}</ul>}
          </>
        )}
      </div>

      <div className="flex flex-col gap-3 lg:sticky lg:top-40">
        {!guest && (
          <Card className="flex flex-col gap-3">
            <SectionTitle>Customer</SectionTitle>
            <Field ref={nameBox} label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" />
            <Field ref={phoneBox} label="Mobile" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="off" />
          </Card>
        )}
        <MethodPicker pay={pay} total={collect} allowComp={can("comp_topup")} />
        <Field label={comp ? "Reason (required for complimentary)" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        {canCard && (
          <Card className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <CreditCard className="size-6 shrink-0 text-brand" />
              {cardUid ? <p className="min-w-0 text-base">Add-ons go on card <b className="font-mono">{cardUid}</b></p> : <p className="text-base text-muted">To put the add-ons on a card, tap the card now.</p>}
            </div>
            {cardUid && <button type="button" aria-label="Don't use a card" onClick={() => setCardUid(null)} className="grid size-12 shrink-0 place-items-center rounded-full bg-field"><X className="size-5" /></button>}
          </Card>
        )}
        {canCard && !cardUid && <ManualEntry label="Type card number" placeholder="Card number" onSubmit={(v) => setCardUid(v.replace(/[^A-Z0-9]/gi, "").toUpperCase())} />}
        <Card>
          {priced.lines.length === 0 ? <p className="text-base text-muted">Nothing picked yet</p> : (
            <ul className="flex flex-col gap-1 text-base">
              {priced.lines.map((l) => <li key={l.ticketTypeId} className="flex justify-between gap-3"><span>{l.qty} × {l.label}</span><span className="tabular-nums">{rupees(l.amount)}</span></li>)}
            </ul>
          )}
          {!comp && discount && (
            <p className="mt-2 flex justify-between gap-3 border-t border-line pt-2 text-base font-semibold text-free"><span className="min-w-0 [overflow-wrap:anywhere]">{discount.name}</span><span className="tabular-nums">−{rupees(discount.amount)}</span></p>
          )}
          <p id="ops-pay" className="mt-2 flex scroll-mt-40 items-baseline justify-between border-t border-line pt-2"><span className="text-base font-semibold">To collect</span><span className="text-4xl font-semibold tabular-nums">{rupees(collect)}</span></p>
          {comp && priced.total > 0 && <p className="text-sm text-warn">Complimentary: worth {rupees(priced.total)}, nothing collected.</p>}
          {!comp && !member && memberRules.map((r) => <p key={r.id} className="text-sm text-muted">{audienceLabel(r)}: {ruleValueLabel(r)}. Applied from their number if they have it; you confirm the new total before the sale.</p>)}
        </Card>
        {member && (
          <div role="alert" className="flex flex-col gap-1 rounded-2xl bg-feature p-4 text-white">
            <p className="text-sm font-medium text-feature-muted">{member.tags.length ? `Member: ${member.tags.join(", ")}` : "Member discount"}</p>
            <p className="font-display text-xl font-medium [overflow-wrap:anywhere]">{member.name}: {rupees(member.amount)} off</p>
            <p className="text-base">Was <span className="tabular-nums line-through">{rupees(member.was)}</span>, now <b className="tabular-nums">{rupees(member.total)}</b>. Nothing is sold yet: tell the customer, then confirm below.</p>
          </div>
        )}
        {problem && <p role="alert" className="text-base font-semibold text-danger">{problem}</p>}
        {sell.error && sell.error.code !== "stale_catalog" && <ErrorNote error={saleError(sell.error)} permission="sell" />}
        <PayBlocked />
        <TotalBar amount={collect} count={priced.lines.reduce((n, l) => n + l.qty, 0)} targetId="ops-pay" />
        <KeyButton size="lg" block className="h-16 text-xl" shortcut={cart.isEmpty ? undefined : "Enter"} loading={sell.pending} disabled={cart.isEmpty || !!problem || !!splitTodo || !canPay} onClick={confirm}>
          {cart.isEmpty ? "Pick something to sell" : collect > 0 ? `Collect ${splitTodo ? rupees(collect) : collectWords(pay.paid(collect), collect)} and confirm` : "Confirm free sale"}
        </KeyButton>
        {!cart.isEmpty && <KeyButton size="lg" block variant="secondary" shortcut="Delete" shortcutLabel="Clear the sale" disabled={sell.pending} onClick={() => restart(guest)}>Clear</KeyButton>}
      </div>
    </div>
  );
}
