"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Camera, CameraOff, CreditCard, ScanLine, ShoppingBag, Store, Wallet } from "lucide-react";
import { entryByQr, entryOnCard, type EntryMode, type OpsCardView, type OpsEntitlementView, type OpsScanResult } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { bookingCodeFromQr, useQrCamera, type CameraState } from "@/components/host/use-qr-camera";
import { describeOpsError, isOpsError, opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { GuestPicker, TicketsBought } from "../boxoffice/parts";
import { useCardReader } from "@/lib/ops/use-card-reader";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { loadableFor, scanPanel } from "@/lib/ops/tap";
import { cn } from "@/lib/utils";
import { useOpsNav } from "../nav";
import { BigStepper, Card, ErrorNote, GuestEntry, KeyButton, MemberTags, PanelButton, ResultPanel, rupees, SectionTitle, signal, UnsureRetry } from "../ui";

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

export function entitlementLine(e: OpsEntitlementView) {
  const day = e.dayLabel ?? "any day";
  return `${e.label} · ${day}`;
}

/**
 * Gate and help desk: every ticket read lands here, and a typed booking ID or mobile number. Admit with one press;
 * re-arms itself for the next guest. A number several guests booked with lists them to pick one.
 */
export function ScanScreen({ code: initialCode }: { code?: string }) {
  const { path, booth, can, state } = useOps();
  const nav = useOpsNav();
  const [result, setResult] = useState<OpsScanResult | null>(null);
  const [qty, setQty] = useState(1);
  const [admitted, setAdmitted] = useState<{ qty: number; name: string } | null>(null);
  const admit = useOpsAction<OpsScanResult>();
  const { reset: resetAdmit } = admit;
  /** This operator can give out cards here: after admitting, the guest stays up for the card step instead of clearing. */
  const cardStep = can("issue_card") && state.wallet.enabled;
  const mode: EntryMode = state.entryMode ?? "qr";
  const byQr = entryByQr(mode);
  /** The box office can put this guest's entry on a card: offered when entry is on the card and this operator has it. */
  const toBoxOffice = entryOnCard(mode) && nav.tabs.includes("boxoffice");

  const scan = useMutation({
    mutationFn: (code: string) => opsFetch<OpsScanResult>(path("scan"), { body: { code, boothId: booth?.id ?? null } }),
    onSuccess: (r) => {
      setAdmitted(null);
      admit.reset();
      setResult(r);
      setQty(Math.max(1, r.booking?.entryToday?.remaining ?? 1));
      signal(r.choices?.length ? "warn" : scanPanel(r.verdict, state.entryMode ?? "qr", !!r.booking?.entryToday).tone);
    },
    onError: () => {
      setResult(null);
      signal("bad");
    },
  });
  const byCard = useMutation({
    mutationFn: (uid: string) => opsFetch<OpsCardView>(path("cards", uid)),
    // At a gate that takes entry off the card, a card tapped here is a guest coming in: the Entry screen takes it.
    onSuccess: (c) => (nav.tabs.includes("tap") ? nav.go({ tab: "tap", uid: c.card.uid }) : c.booking ? scan.mutate(c.booking.code) : nav.go({ tab: "lookup", uid: c.card.uid })),
    onError: (e, uid) => {
      const fresh = isOpsError(e, "card_not_found");
      // A blank card tapped while a guest is up: issue it to them.
      const g = result?.booking;
      if (fresh && g && result?.verdict !== "invalid" && cardStep) return nav.go({ tab: "issue", guest: g, uid });
      signal("bad");
      toast.error(fresh ? `Card ${uid} hasn't been issued for this event` : "Couldn't read that card");
    },
  });
  const { mutate: runScan } = scan;
  const busy = admit.busy;

  const lookup = (code: string) => {
    if (busy) return void toast.message("Finish admitting this guest first");
    runScan(code);
  };

  useCardReader({ ticket: lookup, card: (uid) => (busy ? toast.message("Finish admitting this guest first") : byCard.mutate(uid)), block: true });

  const { videoRef, state: cameraState, start: startCamera, stop: stopCamera } = useQrCamera((value) => {
    const c = bookingCodeFromQr(value);
    if (c) lookup(c);
    else toast.error("That QR code isn't a ticket for this app");
  });
  const live = cameraState === "scanning" || cameraState === "starting";
  const autoStart = useSyncExternalStore(noSub, cameraWanted, () => false);

  // Opened with a code (a ticket was read on another screen), or the camera was on last time on this device.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (initialCode) runScan(initialCode);
    if (autoStart) void startCamera();
  }, [initialCode, runScan, autoStart, startCamera]);

  // After a successful admit: show it, then clear for the next guest (unless the card step follows).
  useEffect(() => {
    if (!admitted || cardStep) return;
    const t = window.setTimeout(() => {
      setAdmitted(null);
      setResult(null);
      resetAdmit();
    }, 1500);
    return () => window.clearTimeout(t);
  }, [admitted, cardStep, resetAdmit]);

  const setCamera = (on: boolean) => {
    try {
      window.localStorage.setItem(CAMERA_KEY, on ? "1" : "0");
    } catch {}
    if (on) void startCamera();
    else stopCamera();
  };

  const guest = result?.booking ?? null;
  const entry = guest?.entryToday ?? null;
  const today = state.sessions.find((s) => s.id === state.todaySessionId)?.label ?? "today";
  const canAdmit = byQr && result?.verdict === "ok" && !!entry && entry.remaining > 0;
  const shown = scanPanel(result?.verdict ?? "invalid", mode, !!result?.booking?.entryToday);
  /** In "card" mode, or "both", a guest with something left today can be sent to have it put on a card. */
  const toLoad = loadableFor(guest, mode).length > 0;
  const offerCard = toBoxOffice && toLoad && result?.verdict !== "invalid";
  const activeCards = guest?.cards.filter((c) => c.status === "active") ?? [];
  const next = () => {
    setAdmitted(null);
    setResult(null);
    admit.reset();
  };

  // Keyboard: Enter admits, + / − change how many, Esc clears for the next guest; I / S / V are on their buttons.
  const maxNow = canAdmit && entry ? entry.remaining : 0;
  useShortcut({ keys: ["+", "ArrowUp"], label: "Admit one more", enabled: maxNow > 1 && !admit.busy && !admitted, run: () => setQty((q) => Math.min(maxNow, q + 1)) });
  useShortcut({ keys: ["-", "ArrowDown"], label: "Admit one fewer", enabled: maxNow > 1 && !admit.busy && !admitted, run: () => setQty((q) => Math.max(1, Math.min(maxNow, q) - 1)) });

  const doAdmit = () => {
    if (!entry || !guest) return;
    const n = Math.min(qty, entry.remaining);
    admit.run(
      path("admit"),
      { entitlementId: entry.id, qty: n, boothId: booth?.id ?? null },
      {
        onSuccess: (r) => {
          signal("ok");
          setResult(r);
          setAdmitted({ qty: n, name: guest.name });
        },
        onError: () => signal("bad"),
      },
    );
  };

  const canTopup = can("topup") && state.wallet.enabled;
  const guestExtras = guest && (
    <>
      <TicketsBought tickets={guest.tickets} />
      {(guest.addons.length > 0 || guest.entries.length > (entryOnCard(mode) ? 0 : 1)) && (
        <Card>
          <SectionTitle>Bought</SectionTitle>
          <ul className="flex flex-col divide-y divide-line text-base">
            {[...guest.entries, ...guest.addons].map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                <span className={cn("min-w-0", !e.validToday && "text-muted")}>{e.qty} × {entitlementLine(e)}</span>
                <span className="shrink-0 text-right text-sm font-semibold">
                  {e.remaining > 0 ? <span className="text-free">{e.remaining} unused</span> : <span className="text-muted">none left</span>}
                  {e.used > 0 && <span className="block font-normal text-muted">{e.used} {e.kind === "entry" ? (byQr ? (entryOnCard(mode) ? "entered / on card" : "entered") : "on card") : state.cardsInUse ? "used / on card" : "used"}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {!state.cardsInUse ? null : guest.cards.length > 0 ? (
        <Card>
          <SectionTitle>Cards</SectionTitle>
          <ul className="flex flex-col gap-2">
            {guest.cards.map((c) => (
              <li key={c.id} className="flex items-stretch gap-2">
                <button type="button" disabled={!can("lookup")} onClick={() => nav.go({ tab: "lookup", uid: c.uid })} className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 rounded-xl bg-field px-3 py-2 text-left text-base">
                  <span className="truncate font-mono font-semibold">{c.uid}{c.status !== "active" && <span className="ml-2 font-sans text-sm font-semibold uppercase text-danger">{c.status}</span>}</span>
                  <span className="font-semibold tabular-nums">{rupees(c.cash)}</span>
                </button>
                {canTopup && c.status === "active" && (
                  <Button variant="secondary" className="h-auto min-h-12 shrink-0" onClick={() => nav.go({ tab: "topup", uid: c.uid })}><Wallet className="size-5" /> Top up</Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        cardStep && <p className="rounded-2xl bg-field px-4 py-3 text-base font-semibold">No card yet for this guest. Tap a new card on the reader to issue it to them.</p>
      )}
      {cardStep || can("sell") ? (
        <div className="grid grid-cols-2 gap-2">
          {cardStep && (
            <KeyButton size="lg" variant="secondary" className="h-14" shortcut="i" onClick={() => nav.go({ tab: "issue", guest })}><CreditCard className="size-5" /> {activeCards.length ? "Issue another card" : "Issue card"}</KeyButton>
          )}
          {can("sell") && (
            <KeyButton size="lg" variant="secondary" className="h-14" shortcut="s" onClick={() => nav.go({ tab: "sell", guest })}><ShoppingBag className="size-5" /> Sell add-on</KeyButton>
          )}
        </div>
      ) : null}
    </>
  );

  return (
    <div className="grid gap-4 md:grid-cols-2 md:items-start">
      <div className={cn("flex flex-col gap-3", (result || admitted) && "order-last md:order-none")}>
        <div className={cn("relative overflow-hidden rounded-[28px] bg-feature", live ? "aspect-[4/3] max-h-[44dvh] w-full" : "flex min-h-40 flex-col justify-center")}>
          <video ref={videoRef} muted playsInline className={cn("absolute inset-0 size-full object-cover", live ? "opacity-100" : "opacity-0")} aria-hidden />
          {/* Off: icon, hint and button stack in the flow so nothing overlaps. Live: hint and button sit over the video. */}
          <div className={cn("flex flex-col items-center gap-2 p-4 text-center text-white", live ? "absolute inset-x-0 bottom-0" : "relative")}>
            {!live && <ScanLine className="size-8 text-white/40" aria-hidden />}
            <p className="text-base [text-shadow:0_1px_4px_rgba(0,0,0,.6)]" aria-live="polite">{scan.isPending || byCard.isPending ? "Checking…" : CAMERA_HINT[cameraState]}</p>
            <KeyButton variant="onDark" size="lg" className="h-12" shortcut="v" onClick={() => setCamera(!live)} disabled={cameraState === "unsupported"}>
              {live ? <><CameraOff className="size-5" /> Stop camera</> : <><Camera className="size-5" /> Scan with camera</>}
            </KeyButton>
          </div>
        </div>
        <GuestEntry camera={false} shortcut={["/", "b"]} onFind={(q) => lookup(q.value)} />
        {scan.error && <ErrorNote error={scan.error} permission="scan" />}
      </div>

      <div className="flex flex-col gap-3" aria-live="polite">
        {admitted ? (
          <>
            <ResultPanel tone="ok" title={`Admitted ${admitted.qty}`} sub={admitted.name} big={admitted.qty === 1 ? "1 person in" : `${admitted.qty} people in`}>
              {cardStep ? (
                <>
                  {activeCards.length > 0 && (
                    <p className="text-lg font-semibold">{activeCards.length === 1 ? `Has card ${activeCards[0].uid} · ${rupees(activeCards[0].cash)}` : `Has ${activeCards.length} cards`}</p>
                  )}
                  <PanelButton autoFocus shortcut={["Enter", "Escape"]} onClick={next}>Next guest</PanelButton>
                </>
              ) : (
                <p className="text-base font-semibold">Ready for the next guest…</p>
              )}
            </ResultPanel>
            {cardStep && guestExtras}
          </>
        ) : admit.unsure || (admit.state.status === "pending" && admit.state.attempts > 1) ? (
          <UnsureRetry action={admit} what="the admission" />
        ) : result?.choices?.length ? (
          <>
            <GuestPicker guests={result.choices} phone={scan.variables ?? null} onPick={(g) => lookup(g.code)} cards={state.cardsInUse} autoFocus />
            <KeyButton size="lg" block variant="secondary" className="h-12" shortcut="Escape" onClick={next}>
              Next guest
            </KeyButton>
          </>
        ) : result ? (
          <>
            <ResultPanel tone={shown.tone} title={shown.title} sub={shown.sub ?? result.message}>
              {guest && (
                <div>
                  <p className="font-display text-3xl font-medium leading-tight">{guest.name}</p>
                  <p className="text-base opacity-95">{guest.phone ? `${guest.phone} · ` : ""}<span className="font-mono">{guest.code}</span></p>
                  <MemberTags tags={guest.memberTags} onDark className="mt-1.5" />
                </div>
              )}
              {entry && (
                <p className="text-lg font-semibold">
                  Entry · {entry.dayLabel ?? today}: {entry.remaining} of {entry.qty} {byQr ? "still to enter" : "not yet on a card"}
                </p>
              )}
              {guest && guest.amountDue > 0 && (
                <p className="rounded-xl bg-surface px-3 py-2 text-lg font-semibold text-danger">
                  {result.verdict === "ok" ? `${rupees(guest.amountDue)} unpaid on another booking of this guest. This entry is fine.` : `${rupees(guest.amountDue)} still to pay across this guest's bookings. Collect it at the desk.`}
                </p>
              )}
              {mode === "card" && toLoad && result.verdict !== "invalid" && (
                <p className="rounded-xl bg-surface px-3 py-2 text-lg font-semibold text-ink">
                  {toBoxOffice ? "Send them to the box office to put it on a card." : "Send them to the box office to get it on a card, then tap the card at the gate."}
                </p>
              )}
              {admit.error && <p role="alert" className="rounded-xl bg-surface px-3 py-2 text-base font-semibold text-danger">{describeOpsError(admit.error, "scan")}</p>}
              {canAdmit && entry && (
                <>
                  {entry.remaining > 1 && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-2 pl-4 text-ink">
                      <span className="text-lg font-semibold">How many now?</span>
                      <BigStepper value={Math.min(qty, entry.remaining)} min={1} max={entry.remaining} onChange={setQty} label="people to admit" />
                    </div>
                  )}
                  <PanelButton className="h-20 text-2xl font-semibold" autoFocus shortcut="Enter" loading={admit.pending} onClick={doAdmit}>
                    Admit {Math.min(qty, entry.remaining)}
                  </PanelButton>
                </>
              )}
              {offerCard && (
                <PanelButton autoFocus={!canAdmit} shortcut={canAdmit ? "o" : ["Enter", "o"]} disabled={admit.pending} onClick={() => nav.go({ tab: "boxoffice", guest })}>
                  <Store className="size-5" /> {mode === "card" ? "Open box office for this guest" : "Put on a card instead"}
                </PanelButton>
              )}
              <KeyButton size="lg" block variant="ghost" className="h-12 text-current hover:bg-white/15" shortcut="Escape" disabled={admit.pending} onClick={next}>
                Next guest
              </KeyButton>
            </ResultPanel>

            {guestExtras}
          </>
        ) : (
          // The camera box already says how to scan. This card only holds the place on wide screens, plus the
          // one thing the box doesn't say: a tap-card gate, or that a card can be tapped too.
          <Card className={cn("min-h-40 flex-col items-center justify-center gap-1 text-center", byQr && !state.cardsInUse ? "hidden md:flex" : "flex")}>
            <p className="font-display text-2xl font-medium">Ready for the next guest</p>
            {!byQr ? (
              <p className="text-base text-muted">Entry is by tap card here. A ticket QR only shows what the guest holds.</p>
            ) : state.cardsInUse ? (
              <p className="text-base text-muted">You can also tap the guest&apos;s card on the reader.</p>
            ) : null}
          </Card>
        )}
      </div>
    </div>
  );
}
