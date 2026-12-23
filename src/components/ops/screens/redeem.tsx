"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Camera, CameraOff, ScanLine } from "lucide-react";
import type { OpsAddonFindResult, OpsAddonGuest, OpsAddonSellResult, OpsAddonUseResult } from "@/contracts/festival";
import { bookingCodeFromQr, useQrCamera, type CameraState } from "@/components/host/use-qr-camera";
import { describeOpsError, opsFetch, type OpsApiError } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { cn } from "@/lib/utils";
import { BigStepper, Card, ErrorNote, Field, GuestEntry, KeyButton, MemberTags, MethodPicker, methodLabel, PanelButton, PayBlocked, ResultPanel, rupees, SectionTitle, signal, UnsureRetry, collectWords, paidWords, usePayment } from "../ui";

const CAMERA_HINT: Record<CameraState, string> = {
  idle: "Use the handheld scanner, or start the camera",
  starting: "Starting the camera…",
  scanning: "Point the camera at the ticket QR",
  unsupported: "This browser can't scan with the camera. Use the scanner, or type the booking ID or mobile number.",
  denied: "Camera access is blocked. Allow it in the browser settings, or type the booking ID or mobile number.",
  error: "Couldn't start the camera. Use the scanner, or type the booking ID or mobile number.",
};
const CAMERA_KEY = "ops:camera";
const noSub = () => () => {};
const cameraWanted = () => {
  try {
    return window.localStorage.getItem(CAMERA_KEY) === "1";
  } catch {
    return false;
  }
};
/** How long a green result stays up before the screen is ready for the next guest on its own. */
const CLEAR_OK_MS = 4_000;
const TONE = { ok: "ok", used: "warn", none: "warn", unpaid: "bad", invalid: "bad" } as const;
const TITLE: Record<OpsAddonGuest["verdict"], string> = { ok: "Can use it", used: "Already used", none: "Nothing to use here", unpaid: "Not paid", invalid: "Not valid" };

/**
 * An event stall (a movie hall, a ride) at an event without tap cards: scan the guest's ticket QR (or type their
 * booking ID or mobile number), see how many of this stall's add-on they have left, and take them.
 * A scan only shows; "Use" takes. `code` = a ticket read before the screen was open.
 * Staff who may also sell here (`sell`) can sell today's add-on straight away (someone walks up: their mobile number, the
 * money, done), or to a guest just found who has none left, and use it in one step.
 */
export function RedeemScreen({ code }: { code?: string } = {}) {
  const { booth } = useOps();
  if (!booth || booth.type !== "activity") return <ErrorNote error={new Error("Pick an event stall at the top to use tickets.")} />;
  if (!booth.itemKey) return <ErrorNote error={new Error(`${booth.name} has no item set up. Ask the event manager.`)} />;
  // Keyed on the booth, so switching stalls starts clean.
  return <Redeem key={booth.id} code={code} />;
}

function Redeem({ code: initialCode }: { code?: string }) {
  const { booth: maybeBooth, path, canPay, can, state } = useOps();
  const booth = maybeBooth!;
  /** Today's ticket for this stall's item at the counter price, when this operator may sell it. */
  const sellableToday = state.saleItems.find((i) => i.kind === "addon" && i.itemKey === booth.itemKey && i.sessionId === state.todaySessionId) ?? null;
  const onSale = can("sell") ? sellableToday : null;
  /** Why the stall can't sell right now, when this operator could otherwise: shown under a greyed-out Sell button, so the option is never just missing. */
  const sellBlocked = (() => {
    if (!can("sell") || sellableToday) return null;
    const sold = state.saleItems.some((i) => i.kind === "addon" && i.itemKey === booth.itemKey);
    if (state.todaySessionId) return `${booth.name} isn't on sale today: sold out, or not offered on this day. Check Days & prices.`;
    const next = state.sessions.filter((x) => x.endsAt > state.serverTime).sort((x, y) => x.startsAt.localeCompare(y.startsAt))[0];
    if (!next) return "The event is over, so nothing can be sold here.";
    const when = new Date(next.startsAt).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
    return sold ? `Selling here opens on event days. Next: ${next.label}, ${when}.` : `${booth.name} isn't on sale on any coming day. Check Days & prices.`;
  })();
  const [sellTo, setSellTo] = useState<SellTo | null>(null);
  /** Nothing left to use: where they get one. Here when this operator can sell it today, else the box office. */
  const nextStep = (verdict: OpsAddonGuest["verdict"]) =>
    verdict !== "none" && verdict !== "used" ? "" : onSale ? "Sell one here and take the payment." : state.todaySessionId ? "Send them to the box office to buy one." : "";
  const [noBooking, setNoBooking] = useState<string | null>(null);
  const perUse = Math.min(20, Math.max(1, booth.creditsPerTap ?? 1));
  const [found, setFound] = useState<OpsAddonGuest[] | null>(null);
  const [guest, setGuest] = useState<OpsAddonGuest | null>(null);
  const [qty, setQty] = useState(perUse);
  const [done, setDone] = useState<OpsAddonUseResult | OpsAddonSellResult | null>(null);
  const use = useOpsAction<OpsAddonUseResult>();
  const { reset: resetUse } = use;

  const clear = () => {
    setFound(null);
    setGuest(null);
    setDone(null);
    setSellTo(null);
    setNoBooking(null);
    setQty(perUse);
    use.reset();
  };
  const show = (g: OpsAddonGuest) => {
    setGuest(g);
    setQty(Math.max(1, Math.min(perUse, g.available)));
    signal(TONE[g.verdict]);
  };

  const find = useMutation({
    mutationFn: (query: string) => opsFetch<OpsAddonFindResult>(path("addon", "find"), { body: { boothId: booth.id, query } }),
    onSuccess: (r) => {
      setDone(null);
      use.reset();
      setFound(r.guests);
      setSellTo(null);
      setNoBooking(r.guests.length ? null : r.phone ?? null);
      if (r.guests.length === 1) show(r.guests[0]);
      else setGuest(null);
      if (!r.guests.length) signal("warn");
    },
    onError: () => {
      setFound(null);
      setGuest(null);
      setSellTo(null);
      setNoBooking(null);
      signal("bad");
    },
  });
  const { mutate: runFind } = find;
  const lookup = (query: string) => {
    if (use.busy) return void toast.message("Finish this guest first");
    runFind(query);
  };

  useCardReader({ ticket: lookup, card: () => toast.message("Tap cards aren't used at this event. Scan the ticket QR."), block: true });

  const { videoRef, state: cameraState, start: startCamera, stop: stopCamera } = useQrCamera((value) => {
    const c = bookingCodeFromQr(value);
    if (c) lookup(c);
    else toast.error("That QR code isn't a ticket for this app");
  });
  const live = cameraState === "scanning" || cameraState === "starting";
  const autoStart = useSyncExternalStore(noSub, cameraWanted, () => false);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (initialCode) runFind(initialCode);
    if (autoStart) void startCamera();
  }, [initialCode, runFind, autoStart, startCamera]);
  const setCamera = (on: boolean) => {
    try {
      window.localStorage.setItem(CAMERA_KEY, on ? "1" : "0");
    } catch {}
    if (on) void startCamera();
    else stopCamera();
  };

  // Green clears itself for the next guest; the next scan clears it sooner.
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => {
      setDone((d) => (d === done ? null : d));
      setGuest(null);
      setFound(null);
      setSellTo(null);
      setNoBooking(null);
      resetUse();
    }, CLEAR_OK_MS);
    return () => window.clearTimeout(t);
  }, [done, resetUse]);

  const max = guest?.verdict === "ok" ? Math.min(20, guest.available) : 0;
  const n = Math.max(1, Math.min(qty, max));
  const take = () => {
    if (!guest || !max || !canPay) return;
    use.run(
      path("addon", "use"),
      { boothId: booth.id, bookingId: guest.bookingId, qty: n },
      {
        onSuccess: (r) => {
          signal("ok");
          setDone(r);
        },
        onError: () => signal("bad"),
      },
    );
  };

  const counting = max > 1 && !use.busy && !done;
  useShortcut({ keys: ["+", "ArrowUp"], label: "Use one more", enabled: counting, run: () => setQty((q) => Math.min(max, q + 1)) });
  useShortcut({ keys: ["-", "ArrowDown"], label: "Use one fewer", enabled: counting, run: () => setQty((q) => Math.max(1, Math.min(max, q) - 1)) });

  const who = (g: OpsAddonGuest) => (
    <div>
      <p className="font-display text-3xl font-medium leading-tight">{g.name}</p>
      <p className="text-base opacity-95">{g.phone ? `${g.phone} · ` : ""}<span className="font-mono">{g.bookingCode}</span></p>
      <MemberTags tags={g.memberTags} onDark className="mt-1.5" />
    </div>
  );

  return (
    <div className="grid gap-4 md:grid-cols-2 md:items-start">
      <div className={cn("flex flex-col gap-3", (guest || done || sellTo || noBooking || (found && found.length > 1)) && "order-last md:order-none")}>
        <div className={cn("relative overflow-hidden rounded-[28px] bg-feature", live ? "aspect-[4/3] max-h-[44dvh] w-full" : "flex min-h-40 flex-col justify-center")}>
          <video ref={videoRef} muted playsInline className={cn("absolute inset-0 size-full object-cover", live ? "opacity-100" : "opacity-0")} aria-hidden />
          {/* Off: icon, hint and button stack in the flow so nothing overlaps. Live: hint and button sit over the video. */}
          <div className={cn("flex flex-col items-center gap-2 p-4 text-center text-white", live ? "absolute inset-x-0 bottom-0" : "relative")}>
            {!live && <ScanLine className="size-8 text-white/40" aria-hidden />}
            <p className="text-base [text-shadow:0_1px_4px_rgba(0,0,0,.6)]" aria-live="polite">{find.isPending ? "Checking…" : CAMERA_HINT[cameraState]}</p>
            <KeyButton variant="onDark" size="lg" className="h-12" shortcut="v" onClick={() => setCamera(!live)} disabled={cameraState === "unsupported"}>
              {live ? <><CameraOff className="size-5" /> Stop camera</> : <><Camera className="size-5" /> Scan with camera</>}
            </KeyButton>
          </div>
        </div>
        <GuestEntry camera={false} shortcut={["/", "b"]} onFind={(q) => lookup(q.value)} />
        {find.error && <ErrorNote error={find.error} permission="charge" />}
        <PayBlocked />
      </div>

      <div className="flex flex-col gap-3" aria-live="polite">
        {done ? (
          <ResultPanel tone="ok" title={`Used ${done.taken.qty}`} sub={done.guest.name} big={`${done.taken.qty} × ${done.taken.label}`}>
            <MemberTags tags={done.guest.memberTags} onDark />
            {"sale" in done && <p className="text-lg font-semibold">Sold for {rupees(done.sale.total)} · {done.sale.method === "split" ? paidWords(done.sale, done.sale.total) : methodLabel(done.sale.method)} · booking <span className="font-mono">{done.sale.code}</span></p>}
            <p className="text-lg font-semibold">{done.guest.available > 0 ? `${done.guest.available} left on this ticket` : "None left on this ticket"}</p>
            <PanelButton autoFocus shortcut={["Enter", "Escape"]} onClick={clear}>Next guest</PanelButton>
          </ResultPanel>
        ) : use.unsure || (use.state.status === "pending" && use.state.attempts > 1) ? (
          <UnsureRetry action={use} what="the use" />
        ) : sellTo && onSale ? (
          <SellPanel
            to={sellTo}
            item={onSale}
            onCancel={() => setSellTo(null)}
            onSold={(r) => {
              setSellTo(null);
              setDone(r);
            }}
          />
        ) : noBooking ? (
          <ResultPanel tone="warn" title="No booking with that number" sub={onSale ? `Nothing on record for ${noBooking}. You can sell ${booth.name} here.` : `Nothing on record for ${noBooking}. Send them to the box office to buy ${booth.name}.`}>
            {onSale && (
              <PanelButton autoFocus shortcut="Enter" onClick={() => setSellTo({ phone: noBooking })}>
                Sell {booth.name} · {rupees(onSale.price)}
              </PanelButton>
            )}
            <KeyButton size="lg" block variant="ghost" className="h-12 text-current hover:bg-white/15" shortcut="Escape" onClick={clear}>Next guest</KeyButton>
          </ResultPanel>
        ) : guest ? (
          <>
            <ResultPanel tone={TONE[guest.verdict]} title={TITLE[guest.verdict]} sub={nextStep(guest.verdict) ? `${guest.message.replace(/([^.!?])$/, "$1.")} ${nextStep(guest.verdict)}` : guest.message}>
              {who(guest)}
              {use.error && <p role="alert" className="rounded-xl bg-surface px-3 py-2 text-base font-semibold text-danger">{describeOpsError(use.error, "charge")}</p>}
              {max > 0 && (
                <>
                  {max > 1 && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-2 pl-4 text-ink">
                      <span className="text-lg font-semibold">How many now?</span>
                      <BigStepper value={n} min={1} max={max} onChange={setQty} label="to use" />
                    </div>
                  )}
                  <PanelButton className="h-20 text-2xl font-semibold" autoFocus shortcut="Enter" loading={use.pending} disabled={!canPay} onClick={take}>
                    Use {n} · {booth.name}
                  </PanelButton>
                </>
              )}
              {onSale && (guest.verdict === "used" || guest.verdict === "none") && (
                <PanelButton autoFocus shortcut="Enter" onClick={() => setSellTo({ bookingId: guest.bookingId, name: guest.name })}>
                  Sell {booth.name} · {rupees(onSale.price)}
                </PanelButton>
              )}
              <KeyButton size="lg" block variant="ghost" className="h-12 text-current hover:bg-white/15" shortcut="Escape" disabled={use.pending} onClick={clear}>
                Next guest
              </KeyButton>
            </ResultPanel>
            {guest.lines.length > 0 && (
              <Card>
                <SectionTitle>{booth.name} on this ticket</SectionTitle>
                <ul className="flex flex-col divide-y divide-line text-base">
                  {guest.lines.map((l, i) => (
                    <li key={i} className="flex items-center justify-between gap-3 py-2">
                      <span className={cn("min-w-0", !l.validToday && "text-muted")}>{l.qty} × {l.label} · {l.dayLabel ?? "any day"}</span>
                      <span className="shrink-0 text-sm font-semibold">{l.remaining > 0 ? <span className={l.validToday ? "text-free" : "text-muted"}>{l.remaining} unused</span> : <span className="text-muted">none left</span>}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        ) : found && found.length > 1 ? (
          <Card>
            <SectionTitle>{found.length} guests with that number. Pick one.</SectionTitle>
            <ul className="flex flex-col gap-2">
              {found.map((g) => (
                <li key={g.bookingId}>
                  <button type="button" onClick={() => show(g)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl bg-field px-3 py-2 text-left text-base">
                    <span className="min-w-0"><span className="block truncate font-semibold">{g.name}</span><span className="font-mono text-sm text-muted">{g.bookingCode}</span></span>
                    <span className={cn("shrink-0 text-sm font-semibold", g.verdict === "ok" ? "text-free" : "text-muted")}>{g.verdict === "ok" ? `${g.available} left` : TITLE[g.verdict]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <Card className="flex min-h-40 flex-col items-center justify-center gap-3 text-center">
            <div>
              <p className="font-display text-2xl font-medium">Ready for the next guest</p>
              <p className="text-base text-muted">
                Scan the guest&apos;s ticket QR to use their {booth.name}
                {onSale ? ", or sell one now." : "."}
              </p>
            </div>
            {onSale ? (
              <>
                <KeyButton size="lg" block className="h-16 text-lg font-semibold" shortcut="s" disabled={!canPay} onClick={() => setSellTo({ walkIn: true })}>
                  Sell {booth.name} · {rupees(onSale.price)}
                </KeyButton>
                {!canPay && <p className="text-sm text-muted">Selling is paused until this device is back online.</p>}
              </>
            ) : sellBlocked ? (
              <>
                <KeyButton size="lg" block className="h-16 text-lg font-semibold" disabled>
                  Sell {booth.name}
                </KeyButton>
                <p className="text-sm text-muted">{sellBlocked}</p>
              </>
            ) : sellableToday && !can("sell") ? (
              <p className="text-sm text-muted">To sell {booth.name} here, the event manager gives you “Sell tickets and add-ons”.</p>
            ) : null}
          </Card>
        )}
      </div>
    </div>
  );
}

/** A guest just found, a number searched with no booking behind it, or someone who walked up (number typed at the sale). */
type SellTo = { bookingId: string; name: string } | { phone: string } | { walkIn: true };

/** Sell today's add-on at the stall and use it at once: how many, how it was paid, then one confirm. */
function SellPanel({ to, item, onCancel, onSold }: { to: SellTo; item: { name: string; price: number; remaining: number }; onCancel: () => void; onSold: (r: OpsAddonSellResult) => void }) {
  const { booth: maybeBooth, path, canPay, can, state } = useOps();
  const booth = maybeBooth!;
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("phone" in to ? to.phone : "");
  const [qty, setQty] = useState(1);
  const pay = usePayment();
  const { method } = pay;
  /** A member discount the server found for this buyer: the lower total, confirmed by pressing the button again. */
  const [offer, setOffer] = useState<{ qty: number; name: string; total: number } | null>(null);
  const sell = useOpsAction<OpsAddonSellResult>();
  const max = Math.max(1, Math.min(20, item.remaining));
  const listed = Math.round(item.price * qty * 100) / 100;
  const total = offer && offer.qty === qty ? offer.total : listed;
  const collect = method === "complimentary" ? 0 : total;
  const splitTodo = pay.problem(collect);
  const isNew = !("bookingId" in to);
  const walkIn = "walkIn" in to;
  const digits = phone.replace(/\D/g, "").slice(-10);
  const phoneOk = /^[6-9]\d{9}$/.test(digits);

  const confirm = () => {
    if (!canPay || splitTodo) return;
    if (isNew && !phoneOk) return void toast.error("Enter the guest's 10-digit mobile number");
    sell.run(
      path("addon", "sell"),
      { boothId: booth.id, ...("bookingId" in to ? { bookingId: to.bookingId } : { customer: { name: name.trim(), phone: digits } }), qty, ...pay.paid(collect), expectedTotal: collect, version: state.version },
      {
        onSuccess: (r) => {
          signal("ok");
          onSold(r);
        },
        onError: (e: OpsApiError) => {
          signal("bad");
          if (e.code === "discount_applies") {
            const d = (e.extra.discount ?? {}) as { name?: string };
            setOffer({ qty, name: d.name ?? "Member discount", total: Number(e.extra.total ?? listed) });
            sell.reset();
          } else if (e.code === "stale_catalog") toast.warning("Prices were just updated. Check the new total and confirm again.");
        },
      },
    );
  };

  if (sell.unsure || (sell.state.status === "pending" && sell.state.attempts > 1)) return <UnsureRetry action={sell} what={`the ${rupees(collect)} sale`} />;

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <p className="font-display text-2xl font-medium leading-tight">Sell {booth.name}</p>
        <p className="text-base text-muted">{"bookingId" in to ? to.name : walkIn ? "New guest" : `New guest · ${to.phone}`} · {item.name} · {rupees(item.price)} each · used straight away</p>
      </div>
      {walkIn && <Field label="Mobile number" value={phone} inputMode="tel" autoFocus maxLength={14} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile number" />}
      {isNew && <Field label="Name (optional)" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Guest name" />}
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-field p-2 pl-4">
        <span className="text-lg font-semibold">How many?</span>
        <BigStepper value={qty} min={1} max={max} onChange={setQty} label="to sell" />
      </div>
      <MethodPicker pay={pay} total={collect} allowComp={can("comp_topup")} />
      {offer && offer.qty === qty && method !== "complimentary" && <p role="status" className="rounded-xl bg-free-tint px-3 py-2 text-base font-semibold text-free">{offer.name}: {rupees(listed)} becomes {rupees(offer.total)}. Confirm again.</p>}
      {sell.error && sell.error.code !== "stale_catalog" && sell.error.code !== "discount_applies" && <ErrorNote error={sell.error} permission="sell" />}
      <PayBlocked />
      <KeyButton size="lg" block className="h-16 min-w-0 whitespace-normal text-lg font-semibold" shortcut="Enter" loading={sell.pending} disabled={!canPay || !!splitTodo || (isNew && !phoneOk)} onClick={confirm}>
        {collect > 0 ? `Collect ${splitTodo ? rupees(collect) : collectWords(pay.paid(collect), collect)} · sell and use ${qty}` : `Give ${qty} free and use`}
      </KeyButton>
      <KeyButton size="lg" block variant="ghost" className="h-12" shortcut="Escape" disabled={sell.pending} onClick={onCancel}>Back</KeyButton>
    </Card>
  );
}
