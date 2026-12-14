"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Printer, ShoppingBasket, X } from "lucide-react";
import type { LedgerEntry, OpsChargeResult, WalletMethod } from "@/contracts/festival";
import { useKotPrinter } from "../kot";
import type { OpsApiError } from "@/lib/ops/api";
import { menuThings } from "@/lib/ops/cart";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { Kbd, roveArrows, useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { usePricedCart } from "@/lib/ops/use-priced-cart";
import { audienceLabel, ruleValueLabel } from "@/lib/discounts/engine";
import { memberRulesAt, priceStallBill } from "@/lib/discounts/stall";
import { gstRateLabel, gstSummary } from "@/lib/festival/gst";
import { cn } from "@/lib/utils";
import { AmountPad, BigStepper, Card, CardFacts, ErrorNote, Field, KeyButton, PanelButton, PayBlocked, PriceChangeNotice, ResultPanel, rupees, SectionTitle, signal, TapCard, UnsureRetry } from "../ui";

/** Food & drinks: build the order (menu or typed amount), then "Tap card to pay". The tap is the confirmation. */
export function ChargeScreen() {
  const { booth, state, canPay, path, can } = useOps();
  const things = useMemo(() => menuThings(booth), [booth]);
  const cart = usePricedCart(things);
  const allowCustom = !!booth?.allowCustomAmount;
  const [mode, setMode] = useState<"menu" | "custom">("menu");
  /** Which entry panel is showing. The typed amount is added on top of any menu items, so one order can hold both. */
  const typing = allowCustom && (mode === "custom" || things.length === 0);
  const [amount, setAmount] = useState("");
  const [remark, setRemark] = useState("");
  const [step, setStep] = useState<"build" | "pay">("build");
  const [short, setShort] = useState<{ uid: string; balance: number; shortBy: number; total: number } | null>(null);
  /** The tapped card belongs to a member: the discount and new total, waiting for one confirmation. Nothing is charged yet. */
  const [offer, setOffer] = useState<{ uid: string; name: string; amount: number; was: number; total: number; balance: number; tags: string[]; holder: string | null } | null>(null);
  const [done, setDone] = useState<OpsChargeResult | null>(null);
  const [failed, setFailed] = useState<OpsApiError | null>(null);
  const charge = useOpsAction<OpsChargeResult>();
  const kot = useKotPrinter();
  const kotOn = !!booth && booth.kotMode !== "off";
  const printOrder = (entry: LedgerEntry) => booth && entry.orderNo != null && kot.print({ entry, booth, eventTitle: state.listing.title, staffName: state.me.name });

  const extra = allowCustom ? Number(amount || 0) : 0;
  // The stall's GST, worked out exactly as the server does (see priceWithGst), so the total sent always matches.
  // Discounts too: the one rule for everyone that takes the most off comes off first. Member rules need the card, so the server applies those at the tap.
  const listed = Math.round((cart.total + extra) * 100) / 100;
  const priced = priceStallBill(listed, booth ?? { id: "", gstRate: 0, gstInclusive: true }, state.discounts, { listingId: state.listing.id, hostId: state.hostId });
  const total = priced.total;
  const memberRules = booth ? memberRulesAt(state.discounts, booth.id) : [];
  // GST changed on this stall while an order was open: back to the order, with a note, so the new total is never a surprise at the tap.
  const gstKey = booth ? `${booth.id}:${booth.gstRate}:${booth.gstInclusive}:${priced.discount ? `${priced.discount.ruleId}/${priced.discount.amount}` : "-"}` : "";
  const [seenListed, setSeenListed] = useState(listed);
  const [seenGst, setSeenGst] = useState(gstKey);
  const [gstChanged, setGstChanged] = useState(false);
  if (seenGst !== gstKey) {
    setSeenGst(gstKey);
    // Only when the order itself didn't change: adding an item moves a discount too, and that is no surprise.
    if (seenGst.split(":")[0] === booth?.id && seenListed === listed && listed > 0 && !charge.pending) {
      setGstChanged(true);
      setShort(null);
      setStep("build");
    }
  }
  if (seenListed !== listed) setSeenListed(listed);
  const gstLines = booth && (priced.gst > 0 || priced.discount || memberRules.length > 0) && (
    <dl className="mt-2 flex flex-col gap-1 border-t border-line pt-2 text-base">
      {priced.discount && (
        <>
          <div className="flex justify-between gap-3 text-muted"><dt>Items</dt><dd className="tabular-nums">{rupees(priced.listed)}</dd></div>
          <div className="flex justify-between gap-3 font-semibold text-free"><dt className="min-w-0 [overflow-wrap:anywhere]">{priced.discount.name}</dt><dd className="tabular-nums">−{rupees(priced.discount.amount)}</dd></div>
          {(priced.gst <= 0 || booth.gstInclusive) && <div className="flex justify-between gap-3 font-semibold"><dt>Total</dt><dd className="tabular-nums">{rupees(priced.total)}</dd></div>}
        </>
      )}
      {priced.gst <= 0 ? null : booth.gstInclusive ? (
        <div className="flex justify-between gap-3 text-muted"><dt>Includes GST {gstRateLabel(booth.gstRate)}</dt><dd className="tabular-nums">{rupees(priced.gst)}</dd></div>
      ) : (
        <>
          <div className="flex justify-between gap-3 text-muted"><dt>Subtotal</dt><dd className="tabular-nums">{rupees(priced.subtotal)}</dd></div>
          <div className="flex justify-between gap-3 text-muted"><dt>GST {gstRateLabel(booth.gstRate)}</dt><dd className="tabular-nums">{rupees(priced.gst)}</dd></div>
          <div className="flex justify-between gap-3 font-semibold"><dt>Total</dt><dd className="tabular-nums">{rupees(priced.total)}</dd></div>
        </>
      )}
      {memberRules.map((r) => (
        <p key={r.id} className="text-sm text-muted">{audienceLabel(r)}: {ruleValueLabel(r)}. Shown for you to confirm when their card is tapped.</p>
      ))}
    </dl>
  );
  const note = remark.trim();
  const blocked = !canPay || cart.changes.length > 0 || charge.busy;

  const startOver = () => {
    cart.clear();
    setAmount("");
    setRemark("");
    setMode("menu");
    setStep("build");
    setShort(null);
    setOffer(null);
    setDone(null);
    setFailed(null);
    charge.reset();
  };

  /** One confirmed attempt = one new idempotency key (a card tap, or choosing how the shortfall was paid). */
  const pay = (uid: string, shortfall?: WalletMethod, confirmed?: number) => {
    if (!booth || listed <= 0 || blocked) return;
    // After the operator confirmed a member discount, the total sent is the one the server quoted for this card.
    const sentTotal = confirmed ?? total;
    setFailed(null);
    charge.run(
      path("cards", uid, "charge"),
      {
        boothId: booth.id,
        ...(cart.lines.length ? { items: cart.lines.map((l) => ({ itemId: l.id, qty: l.qty })) } : {}),
        ...(extra > 0 ? { customAmount: extra } : {}),
        ...(note ? { note } : {}),
        expectedTotal: sentTotal,
        version: state.version,
        ...(shortfall ? { topupShortfall: { method: shortfall } } : {}),
      },
      {
        onSuccess: (r) => {
          signal("ok");
          setShort(null);
          setOffer(null);
          setDone(r);
          // "Print every order": the dialog opens once the success screen is up (with kiosk printing, no dialog at all).
          if (booth?.kotMode === "auto") setTimeout(() => printOrder(r.entry), 60);
          cart.clear();
          setAmount("");
          setRemark("");
          setMode("menu");
          setStep("build");
        },
        onError: (e) => {
          signal("bad");
          if (e.code === "discount_applies") {
            const d = (e.extra.discount ?? {}) as { name?: string; amount?: number };
            setShort(null);
            setOffer({ uid, name: d.name ?? "Member discount", amount: Number(d.amount ?? 0), was: Number(e.extra.was ?? sentTotal), total: Number(e.extra.total ?? sentTotal), balance: Number(e.extra.balance ?? 0), tags: (e.extra.memberTags as string[] | undefined) ?? [], holder: (e.extra.holderName as string | null | undefined) ?? null });
          } else if (e.code === "insufficient_balance") {
            setOffer(null);
            setShort({ uid, balance: Number(e.extra.balance ?? 0), shortBy: Number(e.extra.shortBy ?? 0), total: Number(e.extra.total ?? sentTotal) });
          } else if (e.code === "stale_catalog") {
            setShort(null);
            setOffer(null);
            setStep("build");
            toast.warning("Prices were just updated. Check the total, then take the card again.");
          } else {
            setShort(null);
            setOffer(null);
            setFailed(e);
          }
        },
      },
    );
  };

  // Outside the pay step a tap must not wander off to another screen mid-order.
  useCardReader({
    card: () => toast.message(done ? 'Press "Next order" first' : listed > 0 ? 'Press "Charge" first, then tap the card' : "Add items first. To check a balance, open Card lookup."),
    block: true,
    enabled: step !== "pay" || !!done || !!short || !!offer || !!failed || charge.unsure,
  });

  // Keyboard: 1–9 and 0 add the first ten menu items, − / Backspace takes one off the last item added, A switches to a typed amount.
  // Enter (Charge), Delete (Clear) and the other steps' keys sit on their buttons below.
  const building = !!booth && step === "build" && !done && !offer && !short && !failed && !charge.unsure && !charge.pending;
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const addThing = (t: (typeof things)[number]) => {
    cart.add(t);
    setLastAdded(t.id);
  };
  const quick = things.slice(0, 10);
  const digit = (i: number) => String((i + 1) % 10);
  useShortcut({
    keys: quick.map((_, i) => digit(i)),
    labels: Object.fromEntries(quick.map((t, i) => [digit(i), `Add ${t.name}`])),
    enabled: building && !typing,
    run: (k) => {
      const t = quick[(Number(k) + 9) % 10];
      if (t) addThing(t);
    },
  });
  useShortcut({
    keys: ["-", "Backspace"],
    label: "Take one off the last item added",
    enabled: building && cart.lines.length > 0,
    run: () => {
      const id = lastAdded && cart.qty[lastAdded] ? lastAdded : cart.lines[cart.lines.length - 1]?.id;
      const t = things.find((x) => x.id === id);
      if (t) cart.set(t, (cart.qty[t.id] ?? 0) - 1);
    },
  });
  useShortcut({ keys: ["a"], label: typing ? "Back to the menu" : "Type a custom amount", enabled: building && allowCustom && things.length > 0, run: () => setMode((m) => (m === "menu" ? "custom" : "menu")) });

  if (!booth) return <ErrorNote error={new Error("Pick a food & drinks booth at the top to take payments.")} />;

  const notice = (
    <PriceChangeNotice
      changes={cart.changes}
      total={total}
      onConfirm={() => {
        cart.acceptChanges();
        setShort(null);
        setStep("build");
      }}
      onClear={startOver}
    />
  );

  if (charge.unsure || (charge.pending && charge.state.status === "pending" && charge.state.attempts > 1))
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <UnsureRetry action={charge} what={`the ${rupees(total)} charge`} />
        <p className="text-center text-base text-muted">Don&apos;t let the customer leave and don&apos;t start a new order until this shows green or red.</p>
      </div>
    );

  if (done)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {kot.node}
        {done.entry.orderNo != null && (
          <div className="flex items-center justify-between gap-3 rounded-[20px] border-2 border-ink px-5 py-3">
            <div>
              <p className="text-sm font-medium text-muted">Order</p>
              <p className="text-5xl font-semibold tabular-nums">#{done.entry.orderNo}</p>
            </div>
            {kotOn && <KeyButton size="lg" variant="secondary" className="h-14" shortcut="p" onClick={() => printOrder(done.entry)}><Printer className="size-5" /> {booth?.kotMode === "auto" ? "Print again" : "Print KOT"}</KeyButton>}
          </div>
        )}
        <ResultPanel tone="ok" title={`Charged ${rupees(Math.abs(done.entry.amount))}`} sub="Balance left on card" big={rupees(done.card.cash)}>
          {done.entry.discount && <p className="text-base font-semibold">{done.entry.discount.name}: {rupees(done.entry.discount.amount)} off</p>}
          {done.entry.tax && done.entry.tax.gst > 0 && <p className="text-base">{done.entry.tax.inclusive ? "Includes" : "Of which"} GST {gstRateLabel(done.entry.tax.rate)}: {rupees(done.entry.tax.gst)}</p>}
          {done.topup && <p className="text-base font-semibold">Collected {rupees(done.topup.collected)} by {done.topup.method ?? "cash"} for the shortfall</p>}
          <CardFacts card={done.card} foodNote />
          <PanelButton autoFocus shortcut={["Enter", "n"]} onClick={startOver}>Next order</PanelButton>
        </ResultPanel>
      </div>
    );

  if (offer)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {notice}
        <div role="alert" className="flex flex-col gap-3 rounded-3xl bg-feature p-5 text-white">
          <p className="text-sm font-medium text-feature-muted">{offer.tags.length ? `Member: ${offer.tags.join(", ")}` : "Member discount"}{offer.holder ? ` · ${offer.holder}` : ""}</p>
          <p className="font-display text-2xl font-medium leading-tight [overflow-wrap:anywhere]">{offer.name}: {rupees(offer.amount)} off</p>
          <dl className="flex flex-col gap-1 text-base">
            <div className="flex justify-between gap-3 opacity-80"><dt>Total before</dt><dd className="tabular-nums line-through">{rupees(offer.was)}</dd></div>
            <div className="flex items-baseline justify-between gap-3 font-semibold"><dt>New total</dt><dd className="text-5xl font-semibold tabular-nums">{rupees(offer.total)}</dd></div>
            <div className="flex justify-between gap-3 opacity-80"><dt>On the card</dt><dd className="tabular-nums">{rupees(offer.balance)}</dd></div>
          </dl>
          <p className="text-base">Nothing has been charged yet. Tell the customer the new total, then confirm.</p>
          <PanelButton autoFocus shortcut="Enter" disabled={blocked} loading={charge.pending} onClick={() => pay(offer.uid, undefined, offer.total)}>{offer.total > 0 ? `Charge ${rupees(offer.total)}` : "Confirm, nothing to pay"}</PanelButton>
          <KeyButton size="lg" block variant="ghost" className="text-white hover:bg-white/15" shortcut="Escape" disabled={charge.pending} onClick={() => { setOffer(null); setStep("build"); }}>Cancel</KeyButton>
        </div>
        <PayBlocked />
      </div>
    );

  if (short)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {notice}
        <ResultPanel tone="bad" title={`Short by ${rupees(short.shortBy)}`} sub={`Balance ${rupees(short.balance)}, bill ${rupees(short.total)}${short.total < total ? " after the member discount" : ""}. Nothing has been charged.`}>
          <PanelButton shortcut="c" disabled={blocked} loading={charge.pending} onClick={() => pay(short.uid, "cash", short.total)}>Collect {rupees(short.shortBy)} cash and charge</PanelButton>
          <div className="grid grid-cols-2 gap-2">
            <PanelButton shortcut="u" disabled={blocked} onClick={() => pay(short.uid, "upi", short.total)}>{rupees(short.shortBy)} by UPI</PanelButton>
            <PanelButton shortcut="k" disabled={blocked} onClick={() => pay(short.uid, "card", short.total)}>{rupees(short.shortBy)} by card</PanelButton>
          </div>
          <KeyButton size="lg" block variant="ghost" className="text-current hover:bg-white/15" shortcut="Escape" disabled={charge.pending} onClick={() => { setShort(null); setStep("build"); }}>
            Cancel
          </KeyButton>
        </ResultPanel>
        <PayBlocked />
      </div>
    );

  if (failed)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <ResultPanel tone="bad" title="Not charged" sub={failed.code === "card_not_found" ? "This card hasn't been issued for this event." : failed.code === "card_replaced" && failed.extra.replacementUid ? `This card was replaced by ${String(failed.extra.replacementUid)}. Ask for the new card.` : undefined}>
          <PanelButton autoFocus shortcut="Enter" onClick={() => setFailed(null)}>Try another card</PanelButton>
          <KeyButton size="lg" block variant="ghost" className="text-current hover:bg-white/15" shortcut="Escape" onClick={startOver}>Cancel order</KeyButton>
        </ResultPanel>
        {failed.code !== "card_not_found" && failed.code !== "card_replaced" && <ErrorNote error={failed} permission="charge" />}
      </div>
    );

  if (step === "pay")
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {notice}
        <PayBlocked />
        <TapCard title={`Tap card to pay ${rupees(total)}`} onCard={(uid) => pay(uid)} disabled={blocked} disabledReason={charge.pending ? "Charging…" : !canPay ? "Paused: no connection" : "Confirm the new prices first"} />
        <Card>
          <ul className="flex flex-col gap-1 text-base">
            {cart.lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-3"><span>{l.qty} × {l.name}</span><span className="tabular-nums">{rupees(l.amount)}</span></li>
            ))}
            {extra > 0 && <li className="flex justify-between gap-3"><span>Custom amount</span><span className="tabular-nums">{rupees(extra)}</span></li>}
          </ul>
          {gstLines}
          {note && <p className="mt-2 border-t border-line pt-2 text-base text-muted [overflow-wrap:anywhere]">Remark: {note}</p>}
        </Card>
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={charge.pending} onClick={() => setStep("build")}>Back to order</KeyButton>
      </div>
    );

  return (
    <div className="flex flex-col gap-4 pb-28 lg:grid lg:grid-cols-[1fr_360px] lg:items-start lg:pb-0">
      {notice}
      {gstChanged && booth && listed > 0 && (
        <p role="alert" className="rounded-2xl border border-warn bg-warn-tint px-4 py-3 text-base font-semibold lg:col-span-2">
          Pricing on this stall just changed ({gstSummary(booth)}{priced.discount ? `; ${priced.discount.name} −${rupees(priced.discount.amount)}` : ""}). The total is now {rupees(total)}. Tell the customer before you charge.
        </p>
      )}
      <div className="flex flex-col gap-3">
        {allowCustom && things.length > 0 && (
          <div className="grid grid-cols-2 gap-2" role="tablist" onKeyDown={roveArrows}>
            {(["menu", "custom"] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("h-12 rounded-xl border-2 text-base font-semibold", mode === m ? "border-brand bg-tint text-brand-ink" : "border-line-strong bg-surface")}>
                {m === "menu" ? "Menu" : extra > 0 ? `Custom amount · ${rupees(extra)}` : "Custom amount"}
                {m === "custom" && <Kbd k="a" className="ml-2 align-middle" />}
              </button>
            ))}
          </div>
        )}
        {typing ? (
          <div className="mx-auto w-full max-w-md"><AmountPad value={amount} onChange={setAmount} chips={[50, 100, 200, 500]} label="Custom amount to charge" autoFocus={things.length > 0} /></div>
        ) : things.length === 0 ? (
          <Card className="text-center text-base text-muted">This booth has no menu items yet. {can("menu") ? "Add them on the Menu screen." : "Ask the event manager to add them."}</Card>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4" onKeyDown={roveArrows}>
            {things.map((t, i) => {
              const n = cart.qty[t.id] ?? 0;
              return (
                <li key={t.id}>
                  <button type="button" onClick={() => addThing(t)} onMouseDown={(e) => e.preventDefault() /* a click doesn't keep focus, so Enter still means Charge */} aria-keyshortcuts={i < 10 ? digit(i) : undefined} aria-label={`Add ${t.name}, ${rupees(t.price)}`} className={cn("relative flex min-h-24 w-full flex-col justify-between rounded-2xl border-2 p-3 text-left active:scale-[0.98]", n ? "border-brand bg-tint" : "border-line bg-surface")}>
                    <span className="text-base font-semibold leading-tight">{i < 10 && <Kbd k={digit(i)} className="mr-1.5 align-[1px]" />}{t.name}</span>
                    <span className="text-lg font-semibold tabular-nums">{rupees(t.price)}</span>
                    {n > 0 && <span className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-brand text-base font-semibold text-on-brand">{n}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-3 lg:sticky lg:top-40">
        {(things.length > 0 || extra > 0) && (
          <Card>
            <SectionTitle>Order</SectionTitle>
            {cart.isEmpty && extra <= 0 ? (
              <p className="flex items-center gap-2 py-3 text-base text-muted"><ShoppingBasket className="size-5" /> Tap items to add them</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line">
                {cart.lines.map((l) => {
                  const t = things.find((x) => x.id === l.id)!;
                  return (
                    <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0"><span className="block truncate text-base font-semibold">{l.name}</span><span className="text-sm text-muted tabular-nums">{rupees(l.amount)}</span></span>
                      <BigStepper value={l.qty} max={t.max} onChange={(v) => cart.set(t, v)} label={l.name} />
                    </li>
                  );
                })}
                {extra > 0 && (
                  <li className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0"><span className="block text-base font-semibold">Custom amount</span><span className="text-sm text-muted tabular-nums">{rupees(extra)}</span></span>
                    <button type="button" onClick={() => setAmount("")} aria-label="Remove custom amount" className="grid size-12 place-items-center rounded-xl border border-line-strong bg-surface active:bg-field"><X className="size-5" /></button>
                  </li>
                )}
              </ul>
            )}
            {gstLines}
          </Card>
        )}
        <Field label="Remark (optional)" value={remark} onChange={(e) => setRemark(e.target.value.slice(0, 200))} placeholder="e.g. table 4, extra cheese" maxLength={200} autoComplete="off" enterKeyHint="done" />
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t border-line bg-surface p-3 lg:static lg:border-0 lg:bg-transparent lg:p-0">
          <PayBlocked />
          <div className="flex items-center gap-3">
            {listed > 0 && <KeyButton variant="secondary" size="lg" className="shrink-0" shortcut="Delete" shortcutLabel="Clear the order" onClick={startOver}>Clear</KeyButton>}
            <KeyButton size="lg" block className="h-16 text-xl" shortcut={listed > 0 ? "Enter" : undefined} disabled={listed <= 0 || !canPay} onClick={() => { setGstChanged(false); setStep("pay"); }}>
              {listed > 0 ? `Charge ${rupees(total)}` : "Add items"}
            </KeyButton>
          </div>
        </div>
      </div>
    </div>
  );
}
