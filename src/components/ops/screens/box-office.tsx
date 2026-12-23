"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CreditCard, Printer, ShoppingBag } from "lucide-react";
import type { OpsBookingView, OpsCardView, OpsFindGuestResult } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { OPS_PERMISSION_LABELS } from "@/contracts/festival";
import { tagLabel } from "@/lib/discounts/engine";
import { isOpsError, opsFetch } from "@/lib/ops/api";
import { loadable, readQuery } from "@/lib/ops/boxoffice";
import { saleThings } from "@/lib/ops/cart";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { usePricedCart } from "@/lib/ops/use-priced-cart";
import { LinkPanel, type LinkDone } from "../boxoffice/link";
import { CardNow, FindStep, GuestSummary, StepBar, type Step } from "../boxoffice/parts";
import { SalePanel, type SaleDone } from "../boxoffice/sale";
import { useReceiptPrinter, type ReceiptJob } from "../receipt";
import { Card, GuestStrip, KeyButton, paidWords, PanelButton, ResultPanel, rupees, collectWords } from "../ui";

type At = Step | "linked";
const LINKED_TITLE: Record<LinkDone["kind"], string> = { issued: "Card issued", loaded: "On the card", topped: "Money added", viewed: "The card as it is" };

/**
 * The box office: find the guest (booking ID, scanned QR or mobile number; or a walk-in), see what they
 * hold, sell them more, then tap a card and put it all on it. One screen for a counter with a queue:
 * Find → Guest → Add → Link card, with "Next guest" clearing everything for the next person.
 */
export function BoxOfficeScreen({ guest: initialGuest, query }: { guest?: OpsBookingView | null; query?: string }) {
  const { path, state, can, booth, locked } = useOps();
  const [guest, setGuest] = useState<OpsBookingView | null>(initialGuest ?? null);
  const [walkIn, setWalkIn] = useState<{ name: string; phone: string } | null>(null);
  const [at, setAt] = useState<At>(initialGuest ? "guest" : "find");
  // On a phone each step is longer than the screen: start every step (and every new guest) from the top, so what just
  // happened ("Sold ₹368 …") is what staff see first.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [at]);
  const [found, setFound] = useState<OpsFindGuestResult | null>(null);
  const [sold, setSold] = useState<SaleDone | null>(null);
  const [linked, setLinked] = useState<LinkDone | null>(null);
  const [link, setLink] = useState<{ n: number; uid?: string }>({ n: 0 });
  /** Bumped by "Next guest", so the find step starts empty. */
  const [round, setRound] = useState(0);
  const things = useMemo(() => saleThings(state), [state]);
  const cart = usePricedCart(things);

  const receipts = useReceiptPrinter();
  const receiptMode = booth?.receiptMode ?? "off";
  /** The last sale's receipt and the last card's (fee, money, what went on it): each can be printed again. */
  const [receipt, setReceipt] = useState<{ sale: ReceiptJob | null; card: ReceiptJob | null }>({ sale: null, card: null });
  const giveReceipt = (kind: "sale" | "card", job: ReceiptJob) => {
    if (receiptMode === "off") return;
    setReceipt((r) => ({ ...r, [kind]: job }));
    if (receiptMode === "auto") window.setTimeout(() => receipts.print(job), 60);
  };

  /** Tap cards are switched on at this event. With them off there is no "Link card" step. */
  const cards = state.cardsInUse;
  const canLink = cards && can("issue_card");
  const linkWhy = `Linking a card needs the "${OPS_PERMISSION_LABELS.issue_card}" permission.`;

  const adopt = (g: OpsBookingView) => {
    setGuest(g);
    setWalkIn(null);
    setFound(null);
    setSold(null);
    setLinked(null);
    setReceipt({ sale: null, card: null });
    cart.clear();
    setAt("guest");
  };
  const find = useMutation({
    mutationFn: (q: string) => opsFetch<OpsFindGuestResult>(path("guests", "find"), { body: { query: q } }),
    onSuccess: (r) => {
      if (r.guests.length === 1) return adopt(r.guests[0]);
      setGuest(null);
      setWalkIn(null);
      setFound(r);
      setAt("find");
    },
  });
  /** The guest again after something changed what they hold (a card linked). */
  const refresh = useMutation({
    mutationFn: (code: string) => opsFetch<OpsFindGuestResult>(path("guests", "find"), { body: { query: code } }),
    onSuccess: (r) => r.guests[0] && setGuest(r.guests[0]),
  });
  const byCard = useMutation({
    mutationFn: (uid: string) => opsFetch<OpsCardView>(path("cards", uid)),
    onSuccess: (c) => (c.booking ? adopt(c.booking) : toast.message(`Card ${c.card.uid} has no booking behind it. Find the guest by their number.`)),
    onError: (e, uid) => toast.error(isOpsError(e, "card_not_found") ? `Card ${uid} isn't issued yet. Find the guest first, then link it.` : "Couldn't read that card"),
  });
  const tag = useMutation({
    mutationFn: (v: { tag: string; on: boolean }) => opsFetch<OpsBookingView>(path("guests", guest!.id, "tags"), { body: v }),
    onSuccess: (g, v) => {
      setGuest(g);
      toast.success(`${tagLabel(v.tag)} ${v.on ? "given" : "removed"}`);
    },
  });

  const lookUp = (q: string) => {
    if (locked) return void toast.warning("Wait: the last action isn't finished");
    find.mutate(q);
  };
  const openLink = (uid?: string) => {
    if (!cards) return void toast.message("Tap cards aren't used at this event");
    if (!canLink) return void toast.error(linkWhy);
    setLink((l) => ({ n: l.n + 1, uid }));
    setAt("link");
  };
  const nextGuest = () => {
    if (locked) return void toast.warning("Wait: the last action isn't finished");
    setGuest(null);
    setWalkIn(null);
    setFound(null);
    setSold(null);
    setLinked(null);
    setReceipt({ sale: null, card: null });
    cart.clear();
    find.reset();
    setRound((n) => n + 1);
    setAt("find");
  };

  // Opened with something to look up (a code read on another screen, a typed number).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const q = query ? readQuery(query) : null;
    if (q && !initialGuest) find.mutate(q.value);
  });

  // Reads on the find, guest and result steps. (The sale and link steps claim their own reads.)
  useCardReader({
    ticket: (code) => lookUp(code),
    card: (uid) => {
      if (locked) return void toast.warning("Wait: the last action isn't finished");
      if (!cards) return void toast.message("Tap cards aren't used at this event. Scan the ticket QR or type their number.");
      if (at === "find") return byCard.mutate(uid);
      if (guest || walkIn) return openLink(uid);
    },
    block: true,
  });

  const onSold = (d: SaleDone) => {
    const g = d.result.booking;
    setGuest(g);
    setWalkIn(null);
    setSold(d);
    setLinked(null);
    giveReceipt("sale", {
      title: "Box office receipt",
      eventTitle: state.listing.title,
      boothName: booth?.name ?? null,
      staffName: state.me.name,
      at: new Date().toISOString(),
      ref: d.result.code,
      guest: { name: g.name || d.customer?.name || null, phone: g.phone || d.customer?.phone || null, cardUid: d.result.card?.card.uid ?? null },
      lines: d.lines,
      discount: d.discount,
      total: d.result.total,
      method: d.paid.method,
      cashPart: d.paid.cashPart,
      note: d.note,
    });
    // What they bought went straight onto their card (a guest with no number): show the card.
    if (d.result.card) {
      setLinked({ card: d.result.card, kind: "loaded", collected: 0, paid: null, lines: [], note: null });
      return setAt("linked");
    }
    if (canLink && loadable(g, state.entryMode).length > 0) return openLink();
    setAt("guest");
  };

  const onLinked = (d: LinkDone) => {
    setLinked(d);
    setAt("linked");
    // The card's answer carries its guest as they are now (what is left to put on a card): no round trip, so a
    // second card tapped straight away for the rest gets the right numbers. Asked again only when it has none.
    if (d.card.booking) setGuest(d.card.booking);
    else if (guest) refresh.mutate(guest.code);
    // A reprint of this guest's sale receipt now names the card it went on.
    setReceipt((r) => (r.sale && !r.sale.guest?.cardUid ? { ...r, sale: { ...r.sale, guest: { ...r.sale.guest, cardUid: d.card.card.uid } } } : r));
    if (d.lines.length)
      giveReceipt("card", {
        title: "Card receipt",
        eventTitle: state.listing.title,
        boothName: booth?.name ?? null,
        staffName: state.me.name,
        at: new Date().toISOString(),
        ref: guest?.code ?? null,
        guest: { name: d.card.card.holderName ?? guest?.name ?? null, phone: guest?.phone || d.card.card.holderPhone || null, cardUid: d.card.card.uid },
        lines: d.lines,
        total: d.collected,
        method: d.paid?.method ?? null,
        cashPart: d.paid?.cashPart,
        balanceAfter: d.card.cash,
        note: d.note,
      });
  };

  const who = guest || walkIn;
  const step: Step = at === "linked" ? "link" : at;
  const order: Step[] = ["find", "guest", "add", "link"];
  const doneSteps = order.slice(0, order.indexOf(step) + (at === "linked" ? 1 : 0));
  const left = guest ? loadable(guest, state.entryMode).reduce((s, l) => s + l.remaining, 0) : 0;

  const saleReceipt = receiptMode !== "off" ? receipt.sale : null;
  const cardReceipt = receiptMode !== "off" ? receipt.card : null;
  const printButton = saleReceipt && (
    <Button variant="secondary" className="h-12 shrink-0" onClick={() => receipts.print(saleReceipt)}><Printer className="size-5" /> Print receipt</Button>
  );
  const soldBanner = sold && (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-free-tint px-4 py-3 text-free">
      <p className="min-w-0 text-base font-semibold">
        Sold {sold.result.total > 0 ? `${rupees(sold.result.total)} · ${paidWords(sold.paid, sold.result.total)}` : "free"} · booking <span className="font-mono">{sold.result.code}</span>
      </p>
      {at !== "linked" && cards && printButton}
    </div>
  );
  const strip = guest ? (
    <GuestStrip guest={guest} onClear={locked ? undefined : nextGuest} />
  ) : walkIn ? (
    <Card className="flex items-center justify-between gap-3 text-base">
      <p className="min-w-0"><b>Walk-in</b>{walkIn.name ? ` · ${walkIn.name}` : ""}{walkIn.phone ? ` · ${walkIn.phone}` : " · no number"}</p>
      {!locked && <Button variant="secondary" size="sm" className="h-11 shrink-0" onClick={nextGuest}>Not this guest</Button>}
    </Card>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      {receipts.node}
      <StepBar
        cards={cards}
        current={step}
        done={doneSteps}
        open={{ find: !locked && cart.isEmpty && !!who, guest: !locked && !!guest, add: !locked && !!who, link: !locked && !!who && canLink }}
        onGo={(s) => (s === "find" ? nextGuest() : s === "link" ? openLink() : setAt(s))}
        badge={{ add: cart.count > 0 ? String(cart.count) : undefined }}
      />

      {at === "find" && <FindStep key={round} cards={cards} busy={find.isPending || byCard.isPending} error={find.error} result={found} onFind={lookUp} onPick={adopt} onWalkIn={(w) => { setWalkIn(w); setGuest(null); setAt("add"); }} />}

      {at === "guest" && guest && (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px] lg:items-start">
          <div className="flex min-w-0 flex-col gap-3">
            {soldBanner}
            <GuestSummary cards={cards} guest={guest} entryMode={state.entryMode} allTags={state.memberTags} onTag={(t, on) => tag.mutate({ tag: t, on })} tagBusy={tag.isPending} tagError={tag.error} onNext={locked ? undefined : nextGuest} />
          </div>
          <div className="flex flex-col gap-3 lg:sticky lg:top-40">
            <KeyButton size="lg" block className="h-16 text-xl" shortcut="a" onClick={() => setAt("add")}>
              <ShoppingBag className="size-6" /> Add more
            </KeyButton>
            {cards ? (
              <>
                <KeyButton size="lg" block variant={left > 0 ? "primary" : "secondary"} className="h-16 text-xl" shortcut="l" disabled={!canLink} onClick={() => openLink()}>
                  <CreditCard className="size-6" /> {left > 0 ? `Link a card (${left} to put on)` : "Link a card"}
                </KeyButton>
                <p className="text-base text-muted">{canLink ? "Or tap a card on the reader to link it straight away." : linkWhy}</p>
              </>
            ) : (
              <>
                {printButton}
                <KeyButton size="lg" block variant="secondary" className="h-16 text-xl" shortcut="n" onClick={nextGuest}>Next guest</KeyButton>
                <p className="text-base text-muted">Entry is by the ticket QR at the gate, and add-ons are used by showing the same QR at their stall.{state.hasFoodCounter ? " Member discounts on food apply at the food billing counter when their ticket is scanned there." : ""}</p>
              </>
            )}
          </div>
        </div>
      )}

      {at === "add" && who && (
        <>
          {strip}
          <SalePanel
            guest={guest}
            walkIn={guest ? null : walkIn}
            onWalkIn={setWalkIn}
            cart={cart}
            things={things}
            onSold={onSold}
            onCard={(uid) => openLink(uid)}
            onTicket={lookUp}
            onBack={() => (guest ? setAt("guest") : nextGuest())}
          />
        </>
      )}

      {at === "link" && who && (
        <>
          {strip}
          {soldBanner}
          {canLink ? (
            <LinkPanel
              key={link.n}
              guest={guest}
              walkIn={guest ? null : walkIn}
              knownCards={found?.cards ?? []}
              initialUid={link.uid}
              onLinked={onLinked}
              onTicket={lookUp}
              onBack={() => setAt(guest ? "guest" : "add")}
            />
          ) : (
            <p className="rounded-2xl bg-warn-tint px-4 py-3 text-base font-semibold text-warn">{linkWhy}</p>
          )}
        </>
      )}

      {at === "linked" && linked && (
        <div className="mx-auto flex w-full max-w-md flex-col gap-4">
          {soldBanner}
          <ResultPanel tone="ok" title={LINKED_TITLE[linked.kind]} sub={guest ? `${guest.name} · money on the card` : "Money on the card"} big={rupees(linked.card.cash)}>
            <CardNow card={linked.card} />
            {linked.collected > 0 && linked.paid && <p className="text-base font-semibold">Collected {collectWords(linked.paid, linked.collected)}</p>}
            {cardReceipt && <PanelButton shortcut="p" onClick={() => receipts.print(cardReceipt)}><Printer className="size-5" /> Print card receipt</PanelButton>}
            {saleReceipt && <PanelButton shortcut="r" onClick={() => receipts.print(saleReceipt)}><Printer className="size-5" /> Print sale receipt</PanelButton>}
            {canLink && left > 0 && !refresh.isPending && <PanelButton shortcut="l" disabled={refresh.isPending} onClick={() => openLink()}>Tap another card for the rest ({left} left)</PanelButton>}
            {guest && <PanelButton shortcut="b" onClick={() => setAt("guest")}>Back to guest</PanelButton>}
            <PanelButton autoFocus shortcut={["Enter", "n"]} onClick={nextGuest}>Next guest</PanelButton>
          </ResultPanel>
        </div>
      )}
    </div>
  );
}
