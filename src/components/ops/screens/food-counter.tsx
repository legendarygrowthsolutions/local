"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BadgeCheck, Camera, CameraOff, Percent, Printer, Search, ShoppingBasket, UserRound, X } from "lucide-react";
import type { ManualDiscount, OpsFoodBill, OpsFoodGuest } from "@/contracts/festival";
import { bookingCodeFromQr, useQrCamera, type CameraState } from "@/components/host/use-qr-camera";
import { Button } from "@/components/ui/button";
import { describeOpsError, opsFetch, type OpsApiError } from "@/lib/ops/api";
import { LOOKUP_HINT, readQuery } from "@/lib/ops/lookup";
import { MAX_MENU_QTY, type PricedThing } from "@/lib/ops/cart";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { usePricedCart } from "@/lib/ops/use-priced-cart";
import { roveArrows, useShortcut } from "@/lib/ops/use-shortcuts";
import { priceCounterBill } from "@/lib/festival/counter-bill";
import { gstRateLabel } from "@/lib/festival/gst";
import { cn } from "@/lib/utils";
import { kotJobsOf, useKotPrinter } from "../kot";
import { BigStepper, Card, ErrorNote, Field, fieldCls, KeyButton, MemberTags, MethodPicker, methodLabel, PanelButton, PayBlocked, PriceChangeNotice, ResultPanel, rupees, SectionTitle, signal, UnsureRetry, paidWords, usePayment } from "../ui";

const ALL = "all";
/** What to tell the cashier when the camera can't be used; null while it is off or working. */
const CAMERA_TROUBLE: Record<CameraState, string | null> = {
  idle: null,
  starting: null,
  scanning: null,
  unsupported: "This browser can't scan with the camera. Use the handheld scanner, or type the booking ID or mobile number.",
  denied: "The camera is blocked for this site. Allow it in the browser, or type the booking ID or mobile number.",
  error: "Couldn't start the camera. Use the handheld scanner, or type the booking ID or mobile number.",
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The central food billing counter: one order across every stall's menu, the guest's number or booking
 * for their member discount (or a discount by hand), the money, and a kitchen ticket per stall.
 */
export function FoodCounterScreen() {
  const { booth, state, canPay, path, can } = useOps();
  const stalls = state.foodStalls;
  /** Every stall's active items as one price list; `stallOf` says whose kitchen each belongs to. */
  const { things, stallOf } = useMemo(() => {
    const stallOf = new Map<string, string>();
    const things: PricedThing[] = [];
    for (const s of stalls)
      for (const i of [...s.items].filter((x) => x.active).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))) {
        stallOf.set(i.id, s.id);
        things.push({ id: i.id, name: i.name, price: i.price, max: MAX_MENU_QTY });
      }
    return { things, stallOf };
  }, [stalls]);
  const cart = usePricedCart(things);
  const [show, setShow] = useState(ALL);
  const [search, setSearch] = useState("");
  const [guest, setGuest] = useState<OpsFoodGuest | null>(null);
  const [who, setWho] = useState("");
  const [manualOn, setManualOn] = useState(false);
  const [manualKind, setManualKind] = useState<ManualDiscount["kind"]>("pct");
  const [manualValue, setManualValue] = useState("");
  const [manualNote, setManualNote] = useState("");
  const [remark, setRemark] = useState("");
  const payment = usePayment();
  const [done, setDone] = useState<OpsFoodBill | null>(null);
  const [failed, setFailed] = useState<OpsApiError | null>(null);
  const bill = useOpsAction<OpsFoodBill>();
  const kot = useKotPrinter();
  const searchBox = useRef<HTMLInputElement>(null);
  const whoBox = useRef<HTMLInputElement>(null);

  const find = useMutation({
    mutationFn: (query: string) => opsFetch<OpsFoodGuest>(path("food", "guest"), { body: { query } }),
    onSuccess: (g) => {
      setGuest(g);
      setWho("");
      signal(g.memberTags.length ? "ok" : "warn");
    },
    onError: () => signal("bad"),
  });
  const lookUp = (raw: string) => {
    const q = readQuery(raw);
    if (!q) return void toast.error(LOOKUP_HINT);
    find.mutate(q.value);
  };

  // The order, stall by stall, priced exactly as the server will price it.
  const manualNum = Number(manualValue || 0);
  const manual: ManualDiscount | null = manualOn && manualNum > 0 ? { kind: manualKind, value: manualKind === "pct" ? Math.min(100, manualNum) : manualNum, note: manualNote.trim() } : null;
  const groups = stalls
    .map((s) => ({ stall: s, lines: cart.lines.filter((l) => stallOf.get(l.id) === s.id) }))
    .filter((g) => g.lines.length > 0);
  const priced = priceCounterBill(
    groups.map((g) => ({ booth: g.stall, listed: r2(g.lines.reduce((sum, l) => sum + l.amount, 0)) })),
    state.discounts,
    { listingId: state.listing.id, hostId: state.hostId },
    { hostTags: guest?.tagKeys ?? [], manual },
  );
  const gstAdded = r2(priced.parts.reduce((s, p, i) => s + (groups[i].stall.gstInclusive ? 0 : p.gst), 0));
  const gstInside = r2(priced.gst - gstAdded);
  const discountNames = [...new Set(priced.parts.map((p) => p.discount?.name).filter((n): n is string => !!n))];
  const manualIncomplete = manualOn && manualNum > 0 && manualNote.trim().length < 2;
  const memberRules = state.discounts.filter((r) => r.active && r.target === "stall" && r.audience === "tag");
  const note = remark.trim();
  const splitTodo = payment.problem(priced.total);
  const blocked = !canPay || cart.changes.length > 0 || bill.busy;

  const startOver = () => {
    cart.clear();
    setGuest(null);
    setWho("");
    setManualOn(false);
    setManualValue("");
    setManualNote("");
    setRemark("");
    payment.reset();
    setSearch("");
    setDone(null);
    setFailed(null);
    find.reset();
    bill.reset();
  };

  const printBill = (b: OpsFoodBill) => {
    if (!booth) return;
    kot.printAll([
      ...(booth.receiptMode !== "off" ? [{ bill: { bill: b, eventTitle: state.listing.title, staffName: state.me.name } }] : []),
      ...kotJobsOf(b, stalls, state.listing.title, state.me.name).map((k) => ({ kot: k })),
    ]);
  };

  const pay = () => {
    if (!booth || cart.isEmpty || blocked || manualIncomplete || splitTodo) return;
    setFailed(null);
    bill.run(
      path("food", "bills"),
      {
        boothId: booth.id,
        items: cart.lines.map((l) => ({ itemId: l.id, qty: l.qty })),
        ...(guest?.phone ? { phone: guest.phone } : {}),
        ...(guest?.bookingId ? { bookingId: guest.bookingId } : {}),
        ...(guest?.name ? { guestName: guest.name } : {}),
        ...(manual ? { manual } : {}),
        ...payment.paid(priced.total),
        ...(note ? { note } : {}),
        expectedTotal: priced.total,
        version: state.version,
      },
      {
        onSuccess: (b) => {
          signal("ok");
          setDone(b);
          if (booth.kotMode === "auto") setTimeout(() => printBill(b), 60);
        },
        onError: (e) => {
          signal("bad");
          if (e.code === "stale_catalog") {
            // The menu, a price or this guest's membership moved since the screen priced the order: read the guest again and show the new total.
            if (guest) find.mutate(guest.bookingCode ?? guest.phone ?? "");
            toast.warning("The total just changed. Check it, then take the money.");
          } else setFailed(e);
        },
      },
    );
  };

  const building = !!booth && !done && !failed && !bill.busy;
  // A ticket scanned at the counter names the guest; a tap card means nothing here.
  useCardReader({
    ticket: (code) => (building ? lookUp(code) : toast.message(done ? 'Press "Next order" first' : "Finish this bill first")),
    card: () => toast.message("This counter takes money, not tap cards. Scan the ticket QR or type the guest's number for a member discount."),
    block: true,
  });
  // The same ticket QR, read with this device's camera (a phone or tablet at the counter has no handheld scanner).
  const { videoRef, state: cameraState, start: startCamera, stop: stopCamera } = useQrCamera((value) => {
    const code = bookingCodeFromQr(value);
    if (!code) return void toast.error("That QR code isn't a ticket for this app");
    lookUp(code);
  });
  const cameraLive = cameraState === "scanning" || cameraState === "starting";
  const cameraOpen = building && !guest;
  // The camera goes off once the guest is on the bill, and whenever the order screen is left.
  useEffect(() => {
    if (!cameraOpen) stopCamera();
  }, [cameraOpen, stopCamera]);
  useShortcut({ keys: ["/"], label: "Search the menu", enabled: building, run: () => searchBox.current?.focus() });
  useShortcut({ keys: ["g"], label: "Guest: booking ID or mobile number", enabled: building, run: () => whoBox.current?.focus() });

  if (!booth) return <ErrorNote error={new Error("Pick the billing counter at the top to take food orders.")} />;

  if (bill.unsure || (bill.pending && bill.state.status === "pending" && bill.state.attempts > 1))
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <UnsureRetry action={bill} what={`the ${rupees(priced.total)} bill`} />
        <p className="text-center text-base text-muted">Don&apos;t start a new order until this shows green or red.</p>
      </div>
    );

  if (done)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {kot.node}
        <ResultPanel tone="ok" title={`Bill #${done.billNo}`} sub={`${done.method === "split" ? paidWords(done, done.total) : methodLabel(done.method)} · ${done.guestName ?? "walk-in"}`} big={rupees(done.total)}>
          <MemberTags tags={done.memberTags} onDark />
          {done.discount > 0 && <p className="text-base font-semibold">Discount given: {rupees(done.discount)}</p>}
          <ul className="flex flex-col gap-1.5 rounded-2xl bg-white/15 p-3 text-base">
            {done.parts.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]"><b>{p.boothName}</b> · {p.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}</span>
                <span className="shrink-0 text-lg font-semibold tabular-nums">#{p.orderNo}</span>
              </li>
            ))}
          </ul>
          {booth.kotMode !== "off" && (
            <PanelButton shortcut="p" onClick={() => printBill(done)}>
              <Printer className="size-5" /> {booth.kotMode === "auto" ? "Print again" : `Print ${done.parts.length} kitchen ticket${done.parts.length === 1 ? "" : "s"}${booth.receiptMode !== "off" ? " and the bill" : ""}`}
            </PanelButton>
          )}
          <PanelButton autoFocus shortcut={["Enter", "n"]} onClick={startOver}>Next order</PanelButton>
        </ResultPanel>
      </div>
    );

  if (failed)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <ResultPanel tone="bad" title="Not billed" sub="Nothing was recorded. No kitchen ticket was made.">
          <PanelButton autoFocus shortcut="Enter" onClick={() => setFailed(null)}>Back to the order</PanelButton>
          <KeyButton size="lg" block variant="ghost" className="text-current hover:bg-white/15" shortcut="Escape" onClick={startOver}>Cancel order</KeyButton>
        </ResultPanel>
        <ErrorNote error={failed} permission="bill" />
      </div>
    );

  const text = search.trim().toLowerCase();
  const shownStalls = stalls
    .filter((s) => show === ALL || s.id === show)
    .map((s) => ({ stall: s, items: things.filter((t) => stallOf.get(t.id) === s.id && (!text || t.name.toLowerCase().includes(text))) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-4 pb-28 lg:grid lg:grid-cols-[1fr_400px] lg:items-start lg:pb-0">
      <PriceChangeNotice changes={cart.changes} total={priced.total} onConfirm={cart.acceptChanges} onClear={startOver} />

      <div className="flex min-w-0 flex-col gap-3">
        {stalls.length === 0 ? (
          <Card className="text-center text-base text-muted">No food stall has a menu yet. The event manager adds stalls and their menus in the event setup.</Card>
        ) : (
          <>
            <label className="relative">
              <span className="sr-only">Search the menu</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
              <input ref={searchBox} value={search} onChange={(e) => setSearch(e.target.value)} maxLength={40} inputMode="search" autoComplete="off" placeholder="Search every stall's menu" className={cn(fieldCls, "h-12 rounded-xl pl-11 pr-11 text-base")} />
              {search && <button type="button" onClick={() => { setSearch(""); searchBox.current?.focus(); }} aria-label="Clear search" className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-field"><X className="size-4" /></button>}
            </label>
            {stalls.length > 1 && (
              <div className="-mx-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Stall" onKeyDown={roveArrows}>
                {[{ id: ALL, name: "All stalls" }, ...stalls].map((s) => {
                  const n = s.id === ALL ? cart.count : cart.lines.filter((l) => stallOf.get(l.id) === s.id).reduce((sum, l) => sum + l.qty, 0);
                  return (
                    <button key={s.id} type="button" role="tab" aria-selected={show === s.id} onClick={() => setShow(s.id)} className={cn("flex h-12 shrink-0 items-center gap-2 rounded-xl border-2 px-4 text-base font-semibold", show === s.id ? "border-brand bg-tint text-brand-ink" : "border-line-strong bg-surface")}>
                      {s.name}
                      {n > 0 && <span className="grid min-w-6 place-items-center rounded-full bg-brand px-1.5 text-sm text-on-brand">{n}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {shownStalls.length === 0 && <p className="rounded-2xl bg-field px-4 py-3 text-base text-muted">{text ? `Nothing on the menu matches “${search.trim()}”.` : "This stall has no items on its menu yet."}</p>}
            {shownStalls.map(({ stall, items }) => (
              <section key={stall.id} aria-label={stall.name} className="flex flex-col gap-2">
                <h3 className="flex items-baseline justify-between gap-3 text-base font-semibold">
                  <span>{stall.name}</span>
                  {stall.gstRate > 0 && <span className="text-sm font-medium text-muted">{stall.gstInclusive ? `incl. GST ${gstRateLabel(stall.gstRate)}` : `+ GST ${gstRateLabel(stall.gstRate)}`}</span>}
                </h3>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4" onKeyDown={roveArrows}>
                  {items.map((t) => {
                    const n = cart.qty[t.id] ?? 0;
                    return (
                      <li key={t.id}>
                        <button type="button" onClick={() => cart.add(t)} onMouseDown={(e) => e.preventDefault()} aria-label={`Add ${t.name} from ${stall.name}, ${rupees(t.price)}`} className={cn("relative flex min-h-24 w-full flex-col justify-between rounded-2xl border-2 p-3 text-left active:scale-[0.98]", n ? "border-brand bg-tint" : "border-line bg-surface")}>
                          <span className="text-base font-semibold leading-tight">{t.name}</span>
                          <span className="text-lg font-semibold tabular-nums">{rupees(t.price)}</span>
                          {n > 0 && <span className="absolute bottom-2 right-2 grid size-8 place-items-center rounded-full bg-brand text-base font-semibold text-on-brand">{n}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>

      <div className="flex flex-col gap-3 lg:sticky lg:top-40">
        <Card className="flex flex-col gap-2">
          <SectionTitle>Guest (for a member discount)</SectionTitle>
          {guest ? (
            <div className="flex items-start justify-between gap-3 rounded-2xl bg-tint px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-lg font-semibold text-brand-ink">{guest.name ?? "Guest"}</p>
                <p className="truncate text-sm text-brand-ink">{guest.phone ?? "No number"}{guest.bookingCode ? <> · <span className="font-mono">{guest.bookingCode}</span></> : " · no booking"}</p>
                <MemberTags tags={guest.memberTags} className="mt-1" />
                {guest.tickets.length > 0 && <p className="mt-1 text-sm text-brand-ink [overflow-wrap:anywhere]">{guest.tickets.map((t) => `${t.qty} × ${t.name}${t.dayLabel ? ` · ${t.dayLabel}` : ""}`).join(", ")}</p>}
                {guest.memberTags.length === 0 && memberRules.length > 0 && <p className="mt-1 text-sm font-semibold text-warn">No membership on this {guest.by === "code" ? "booking" : "number"}: no member discount.</p>}
              </div>
              <Button variant="secondary" size="sm" className="h-11 shrink-0" onClick={() => setGuest(null)} aria-label="Remove the guest from this bill"><X className="size-4" /> Remove</Button>
            </div>
          ) : (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (who.trim()) lookUp(who); }}>
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">Booking ID or mobile number</span>
                <UserRound className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
                <input ref={whoBox} value={who} onChange={(e) => setWho(e.target.value.toUpperCase())} placeholder="Booking ID or mobile" autoComplete="off" autoCapitalize="characters" spellCheck={false} className={cn(fieldCls, "h-12 rounded-xl pl-11 text-base")} />
              </label>
              <Button type="submit" className="h-12 shrink-0" loading={find.isPending} disabled={!readQuery(who)}>Find</Button>
            </form>
          )}
          {!guest && (
            <>
              <div className={cn("relative overflow-hidden rounded-2xl bg-feature", cameraLive ? "aspect-[4/3] max-h-[40dvh] w-full" : "h-0")}>
                <video ref={videoRef} muted playsInline className="absolute inset-0 size-full object-cover" aria-hidden />
                {cameraLive && <p className="absolute inset-x-0 bottom-0 p-3 text-center text-base text-white [text-shadow:0_1px_4px_rgba(0,0,0,.6)]" aria-live="polite">{find.isPending ? "Checking…" : cameraState === "starting" ? "Starting the camera…" : "Point the camera at the ticket QR"}</p>}
              </div>
              <KeyButton variant="secondary" size="lg" block className="h-12" shortcut="v" shortcutLabel="Scan the ticket QR with the camera" onClick={() => (cameraLive ? stopCamera() : void startCamera())} disabled={cameraState === "unsupported"}>
                {cameraLive ? <><CameraOff className="size-5" /> Stop camera</> : <><Camera className="size-5" /> Scan ticket QR with camera</>}
              </KeyButton>
              {CAMERA_TROUBLE[cameraState] && <p role="status" className="text-sm font-semibold text-warn">{CAMERA_TROUBLE[cameraState]}</p>}
            </>
          )}
          {find.error ? <p role="alert" className="text-sm font-semibold text-danger">{describeOpsError(find.error, "bill")}</p> : null}
          {!guest && memberRules.length > 0 && <p className="text-sm text-muted">Members ({memberRules.map((r) => r.name).join("; ")}) get their discount once their ticket is scanned or their number is typed here.</p>}
        </Card>

        <Card>
          <SectionTitle>Order</SectionTitle>
          {cart.isEmpty ? (
            <p className="flex items-center gap-2 py-3 text-base text-muted"><ShoppingBasket className="size-5" /> Tap items to add them</p>
          ) : (
            <div className="flex flex-col gap-3">
              {groups.map((g, i) => (
                <section key={g.stall.id} aria-label={`${g.stall.name} order`}>
                  <p className="flex items-baseline justify-between gap-3 text-sm font-semibold text-muted"><span>{g.stall.name}</span><span className="tabular-nums">{rupees(priced.parts[i].total)}</span></p>
                  <ul className="flex flex-col divide-y divide-line">
                    {g.lines.map((l) => {
                      const t = things.find((x) => x.id === l.id)!;
                      return (
                        <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                          <span className="min-w-0"><span className="block truncate text-base font-semibold">{l.name}</span><span className="text-sm text-muted tabular-nums">{rupees(l.amount)}</span></span>
                          <BigStepper value={l.qty} max={t.max} onChange={(v) => cart.set(t, v)} label={l.name} />
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              <dl className="flex flex-col gap-1 border-t border-line pt-2 text-base">
                {(priced.discount > 0 || gstAdded > 0) && <div className="flex justify-between gap-3 text-muted"><dt>Items</dt><dd className="tabular-nums">{rupees(priced.listed)}</dd></div>}
                {priced.discount > 0 && <div className="flex justify-between gap-3 font-semibold text-free"><dt className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]"><BadgeCheck className="size-4 shrink-0" aria-hidden /> {discountNames.length === 1 ? discountNames[0] : "Discounts"}</dt><dd className="tabular-nums">−{rupees(priced.discount)}</dd></div>}
                {gstAdded > 0 && <div className="flex justify-between gap-3 text-muted"><dt>GST added</dt><dd className="tabular-nums">{rupees(gstAdded)}</dd></div>}
                <div className="flex items-baseline justify-between gap-3 font-semibold"><dt>To collect</dt><dd className="text-3xl tabular-nums">{rupees(priced.total)}</dd></div>
                {gstInside > 0 && <div className="flex justify-between gap-3 text-sm text-muted"><dt>Includes GST</dt><dd className="tabular-nums">{rupees(gstInside)}</dd></div>}
                {groups.length > 1 && <p className="text-sm text-muted">{groups.length} stalls: {groups.length} kitchen tickets.</p>}
              </dl>
            </div>
          )}
        </Card>

        {can("discount") && !cart.isEmpty && (
          <Card className="flex flex-col gap-2">
            <button type="button" aria-expanded={manualOn} onClick={() => setManualOn((v) => !v)} className="flex h-11 items-center justify-between gap-3 text-left text-base font-semibold">
              <span className="flex items-center gap-2"><Percent className="size-5 text-brand" aria-hidden /> Discount by hand</span>
              <span className="text-sm font-medium text-muted">{manualOn ? "Remove" : "Add"}</span>
            </button>
            {manualOn && (
              <>
                <div className="grid grid-cols-[auto_1fr] gap-2">
                  <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Discount type" onKeyDown={roveArrows}>
                    {(["pct", "flat"] as const).map((k) => (
                      <button key={k} type="button" role="radio" aria-checked={manualKind === k} onClick={() => setManualKind(k)} className={cn("h-14 w-14 rounded-2xl border-2 text-lg font-semibold", manualKind === k ? "border-brand bg-brand text-on-brand" : "border-line-strong bg-surface")}>{k === "pct" ? "%" : "₹"}</button>
                    ))}
                  </div>
                  <Field label={manualKind === "pct" ? "Percent off" : "Rupees off"} value={manualValue} onChange={(e) => setManualValue(e.target.value.replace(/[^0-9.]/g, "").slice(0, 7))} inputMode="decimal" autoComplete="off" placeholder={manualKind === "pct" ? "e.g. 50" : "e.g. 100"} />
                </div>
                <Field label="Reason (required)" value={manualNote} onChange={(e) => setManualNote(e.target.value.slice(0, 120))} maxLength={120} autoComplete="off" placeholder="e.g. VIP without ticket, organiser's guest" />
                <p className="text-sm text-muted">Replaces any member discount on this bill. It is recorded under your name.</p>
              </>
            )}
          </Card>
        )}

        <Field label="Remark (optional)" value={remark} onChange={(e) => setRemark(e.target.value.slice(0, 200))} placeholder="e.g. less spicy, table 4" maxLength={200} autoComplete="off" enterKeyHint="done" />
        {!cart.isEmpty && <MethodPicker pay={payment} total={priced.total} label="Paid by" />}

        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t border-line bg-surface p-3 lg:static lg:border-0 lg:bg-transparent lg:p-0">
          <PayBlocked />
          {manualIncomplete && <p className="text-sm font-semibold text-warn">Say why the discount is given.</p>}
          {!cart.isEmpty && priced.total > 0 && <p className="text-sm text-muted lg:text-center">{splitTodo ? "Fill in the cash and UPI amounts, take the money" : payment.method === "split" ? `Take ${paidWords(payment.paid(priced.total), priced.total)}` : `Take ${rupees(priced.total)} by ${paidWords(payment, priced.total)}`} first, then make the bill.</p>}
          <div className="flex items-center gap-3">
            {!cart.isEmpty && <KeyButton variant="secondary" size="lg" className="shrink-0" shortcut="Delete" shortcutLabel="Clear the order" onClick={startOver}>Clear</KeyButton>}
            <KeyButton size="lg" block className="h-16 min-w-0 text-xl" shortcut={cart.isEmpty ? undefined : "Enter"} disabled={cart.isEmpty || blocked || manualIncomplete || !!splitTodo} loading={bill.pending} onClick={pay}>
              {cart.isEmpty ? "Add items" : priced.total > 0 ? `Make bill · ${rupees(priced.total)}` : "Make bill · free"}
            </KeyButton>
          </div>
        </div>
      </div>
    </div>
  );
}
