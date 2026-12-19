"use client";

import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeftRight, BarChart3, ClipboardList, CreditCard, DoorOpen, Keyboard, Store, LoaderCircle, type LucideIcon, ScanLine, NotebookPen, ReceiptText, Search, ShoppingBag, Ticket, Utensils, Wallet, Wifi, WifiOff } from "lucide-react";
import { OPS_PERMISSION_LABELS, type BoothType } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { describeOpsError, isOpsError } from "@/lib/ops/api";
import { OpsProvider, useOps, type OpsLoad } from "@/lib/ops/context";
import { TAB_LABEL, TAB_PERMISSION, tabsFor, type OpsTab } from "@/lib/ops/tabs";
import { CardReaderProvider } from "@/lib/ops/use-card-reader";
import { Kbd, KEYBOARD_ONLY, roveArrows, ShortcutProvider, useOpenShortcutHelp, useShortcut } from "@/lib/ops/use-shortcuts";
import { cn } from "@/lib/utils";
import { OpsNavProvider, type OpsNav, type OpsView } from "./nav";
import { BillsScreen } from "./screens/bills";
import { FoodCounterScreen } from "./screens/food-counter";
import { FoodOrdersScreen } from "./screens/food-orders";
import { BoxOfficeScreen } from "./screens/box-office";
import { ChargeScreen } from "./screens/charge";
import { IssueScreen } from "./screens/issue";
import { LookupScreen } from "./screens/lookup";
import { MenuScreen } from "./screens/menu";
import { ScanScreen } from "./screens/scan";
import { SellScreen } from "./screens/sell";
import { ShiftScreen } from "./screens/shift";
import { TopupScreen } from "./screens/topup";
import { TransactionsScreen } from "./screens/transactions";
import { UseCreditScreen } from "./screens/use-credit";
import { RedeemScreen } from "./screens/redeem";
import { OpsLogout } from "./logout";
import { clock } from "./ui";
import { urlId } from "@/lib/url-id";

const TAB_ICON: Record<OpsTab, LucideIcon> = { boxoffice: Store, tap: DoorOpen, scan: ScanLine, issue: CreditCard, sell: ShoppingBag, topup: Wallet, charge: Utensils, use: Ticket, menu: NotebookPen, bills: ReceiptText, transactions: ArrowLeftRight, lookup: Search, shift: ClipboardList, bill: Utensils, orders: ReceiptText, redeem: Ticket };
const BOOTH_WORD: Record<BoothType, string> = { gate: "Entry gate", desk: "Box office", topup: "Recharge", fnb: "Food & drinks", activity: "Event stall", billing: "Food billing" };

export function OpsPortal({ listingId }: { listingId: string }) {
  return (
    <OpsProvider listingId={listingId} fallback={(load) => <LoadScreen load={load} />}>
      <ShortcutProvider>
        <Shell />
      </ShortcutProvider>
    </OpsProvider>
  );
}

function LoadScreen({ load }: { load: OpsLoad }) {
  if (load.status === "loading")
    return (
      <div className="grid min-h-dvh place-items-center text-muted" role="status">
        <span className="flex items-center gap-3 text-lg font-semibold"><LoaderCircle className="size-6 animate-spin" /> Opening the event…</span>
      </div>
    );
  const forbidden = isOpsError(load.error) && load.error.status === 403;
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center" role="alert">
      <p className="font-display text-2xl font-medium">{forbidden ? "You're not on this event's team" : "Couldn't open the event"}</p>
      <p className="text-base text-muted">{forbidden ? "Ask the event manager to add your mobile number as staff, then sign in with that number." : describeOpsError(load.error)}</p>
      {!forbidden && <Button size="lg" onClick={load.retry}>Try again</Button>}
      <Button size="lg" variant="secondary" asChild><Link href="/ops?pick=1">My events</Link></Button>
      {/* Signed in with the wrong number? Let them switch. */}
      <OpsLogout />
    </div>
  );
}

function Shell() {
  const { state, booth, setBooth, can, online, canPay, updatedAt, listingId, locked } = useOps();
  const tabs = useMemo(
    () => tabsFor(booth?.type ?? null, state.me.permissions, { walletEnabled: state.wallet.enabled, entryMode: state.entryMode, cardsInUse: state.cardsInUse, foodCounter: state.hasFoodCounter }),
    [booth?.type, state.me.permissions, state.wallet.enabled, state.entryMode, state.cardsInUse, state.hasFoodCounter],
  );
  // `n` remounts the screen on every navigation, so it always starts clean with what it was opened with.
  const [at, setAt] = useState<{ view: OpsView | null; n: number; boothId: string | null }>({ view: null, n: 0, boothId: null });
  // A view chosen at another booth doesn't carry over when the booth is switched.
  const boothId = booth?.id ?? null;
  const view = useMemo<OpsView>(() => (at.view && at.boothId === boothId ? at.view : { tab: tabs[0] }), [at, boothId, tabs]);

  const WAIT = "Wait: the last action isn't finished. Press Retry if it asks.";
  const go = useCallback(
    (v: OpsView) => {
      // Leaving a screen whose action is pending or unsure would drop its frozen request (and its key).
      if (locked) return void toast.warning(WAIT);
      setAt((a) => ({ view: v, n: a.n + 1, boothId }));
      // A new screen starts at its top (on a phone the last one was often scrolled far down).
      window.scrollTo({ top: 0 });
    },
    [boothId, locked],
  );
  useEffect(() => {
    if (!locked) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);
  const holdLink = (e: React.MouseEvent) => {
    if (!locked) return;
    e.preventDefault();
    toast.warning(WAIT);
  };
  const nav = useMemo<OpsNav>(() => ({ view, tabs, go, home: () => go({ tab: tabs[0] }) }), [view, tabs, go]);
  // Alt+1…9 opens the screens in the order of the tab row. Through `go`, so a pending action still holds the screen.
  useShortcut({
    keys: tabs.slice(0, 9).map((_, i) => `Alt+${i + 1}`),
    labels: Object.fromEntries(tabs.slice(0, 9).map((t, i) => [`Alt+${i + 1}`, TAB_LABEL[t]])),
    global: true,
    run: (k) => {
      const t = tabs[Number(k.slice(4)) - 1];
      if (t) go({ tab: t });
    },
  });
  const openHelp = useOpenShortcutHelp();

  const need = (tab: Exclude<OpsTab, "shift">) => `You can't do that here: it needs the "${OPS_PERMISSION_LABELS[TAB_PERMISSION[tab]]}" permission.`;
  const today = state.sessions.find((s) => s.id === state.todaySessionId);
  const onlyShift = tabs.length === 1;

  return (
    <CardReaderProvider
      fallback={{
        // A card read on a screen that doesn't take it: the gate's Entry screen where there is one, else Card lookup.
        card: (uid) => (locked ? toast.warning(WAIT) : !state.cardsInUse ? toast.message("Tap cards aren't used at this event") : booth?.type === "gate" && tabs.includes("tap") ? go({ tab: "tap", uid }) : can("lookup") ? go({ tab: "lookup", uid }) : toast.error(need("lookup"))),
        ticket: (code) => (locked ? toast.warning(WAIT) : tabs.includes("redeem") ? go({ tab: "redeem", code }) : can("scan") ? go({ tab: "scan", code }) : toast.error(need("scan"))),
      }}
      onUnreadable={() => toast.error("Couldn't read that. Try again.")}
    >
      <OpsNavProvider value={nav}>
        <div className="flex min-h-dvh flex-col bg-ground">
          <header className="sticky top-0 z-40 border-b border-line bg-surface">
            <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 pt-2 sm:px-5">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-semibold leading-tight">{state.listing.title}</p>
                  {/* Wraps rather than truncating: on a phone the staff name is the part that got cut. */}
                  <p className="text-sm leading-snug text-muted">
                    <b className={today ? "text-brand-ink" : "text-warn"}>{today ? today.label : "Not an event day"}</b> · {state.me.name ?? "Staff"}{state.me.isManager ? " (manager)" : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end text-xs">
                  <div className="flex items-center gap-0.5">
                    <Link href="/ops?pick=1" onClick={holdLink} aria-disabled={locked || undefined} className="hidden h-9 items-center rounded-lg px-2 text-sm font-medium text-muted hover:bg-field sm:flex">Events</Link>
                    <button type="button" onClick={openHelp} aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)" className={cn(KEYBOARD_ONLY, "size-9 items-center justify-center rounded-lg text-muted hover:bg-field")}><Keyboard className="size-[18px]" /></button>
                    <ThemeToggle className="size-9 rounded-lg" />
                    <span className={cn("ml-1 flex items-center gap-1 rounded-full px-2 py-1 font-semibold", canPay ? "bg-free-tint text-free" : "bg-danger text-surface")} role="status">
                      {canPay ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />} {canPay ? "Online" : online ? "No server" : "Offline"}
                    </span>
                  </div>
                  <span className="text-muted">Prices updated {clock(updatedAt)}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {state.booths.length > 1 ? (
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Booth</span>
                    <Select
                      value={booth?.id ?? ""}
                      disabled={locked}
                      onChange={(val) => {
                        setBooth(val);
                        window.scrollTo({ top: 0 });
                        // Don't keep focus on the dropdown: a card read lands as typing, and must not reopen or re-pick it.
                        requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur());
                      }}
                      className="h-12 w-full rounded-xl border border-line-strong bg-field px-3 text-base font-semibold outline-none focus:border-brand">
                      {state.booths.map((b) => <option key={b.id} value={b.id}>{b.name} ({BOOTH_WORD[b.type]})</option>)}
                    </Select>
                  </label>
                ) : (
                  <p className="flex h-12 min-w-0 flex-1 items-center truncate rounded-xl bg-field px-3 text-base font-semibold">{booth ? `${booth.name} (${BOOTH_WORD[booth.type]})` : "No booth"}</p>
                )}
                {can("stats") && (
                  <Link href={`/ops/${urlId(listingId)}/stats`} onClick={holdLink} aria-disabled={locked || undefined} className="flex h-12 shrink-0 items-center gap-1.5 rounded-xl border border-line-strong px-3 text-sm font-semibold"><BarChart3 className="size-4" /> Stats</Link>
                )}
                <OpsLogout compact blocked={locked} onBlocked={() => toast.warning(WAIT)} />
              </div>
              {/* This row scrolls sideways, which clips anything drawn outside a tab, so the focus ring is drawn inside it. */}
              <nav aria-label="Screens" onKeyDown={roveArrows} className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-2 sm:mx-0 sm:gap-2 sm:px-0">
                {tabs.map((t, i) => {
                  const Icon = TAB_ICON[t];
                  const on = view.tab === t;
                  return (
                    <button key={t} type="button" aria-current={on ? "page" : undefined} aria-disabled={locked || undefined} onClick={() => go({ tab: t })} className={cn(
                      // Phones: icon over a short label, the tabs sharing the width, so all of them are in view. Wider: icon beside the label.
                      "flex h-14 min-w-[3.75rem] flex-1 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 text-[11px] font-semibold sm:h-12 sm:flex-none sm:flex-row sm:gap-2 sm:px-4 sm:text-base",
                      locked && !on && "opacity-40", on ? "bg-brand text-on-brand focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand),inset_0_0_0_4px_var(--color-surface)]" : "bg-field text-ink-2 focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]")}>
                      <Icon className="size-5" /> <span className="text-center leading-tight sm:whitespace-nowrap">{TAB_LABEL[t]}</span>
                      {i < 9 && <Kbd k={`Alt+${i + 1}`} />}
                    </button>
                  );
                })}
                {!tabs.includes(view.tab) && (
                  <span aria-current="page" className="flex h-14 min-w-[3.75rem] flex-1 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-1.5 text-[11px] font-semibold text-on-brand sm:h-12 sm:flex-none sm:px-4 sm:text-base">{TAB_LABEL[view.tab]}</span>
                )}
              </nav>
            </div>
            {!canPay && (
              <p role="alert" className="flex items-center justify-center gap-2 bg-danger px-4 py-2 text-center text-sm font-semibold text-surface">
                <WifiOff className="size-4 shrink-0" /> {online ? "Can't reach the server." : "This device is offline."} Taking money is paused. Prices last checked {clock(updatedAt)}.
              </p>
            )}
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-4 sm:px-5">
            {onlyShift && view.tab === "shift" && (
              <p className="mb-4 rounded-2xl bg-warn-tint px-4 py-3 text-base font-semibold text-warn">
                {booth ? `Nothing you're allowed to do at ${booth.name} (${BOOTH_WORD[booth.type]}).` : "No booth is set up for you yet."} Your permissions: {state.me.permissions.length ? state.me.permissions.map((p) => OPS_PERMISSION_LABELS[p]).join(", ") : "none"}. Ask the event manager if that looks wrong.
              </p>
            )}
            <Screen key={at.n} view={view} />
          </main>
        </div>
      </OpsNavProvider>
    </CardReaderProvider>
  );
}

function Screen({ view }: { view: OpsView }) {
  switch (view.tab) {
    case "boxoffice":
      return <BoxOfficeScreen guest={view.guest} query={view.query} />;
    case "tap":
      return <UseCreditScreen uid={view.uid} />;
    case "scan":
      return <ScanScreen code={view.code} />;
    case "issue":
      return <IssueScreen guest={view.guest} uid={view.uid} />;
    case "sell":
      return <SellScreen guest={view.guest} />;
    case "topup":
      return <TopupScreen uid={view.uid} />;
    case "charge":
      return <ChargeScreen />;
    case "use":
      return <UseCreditScreen />;
    case "menu":
      return <MenuScreen />;
    case "bills":
      return <BillsScreen />;
    case "transactions":
      return <TransactionsScreen />;
    case "lookup":
      return <LookupScreen uid={view.uid} />;
    case "redeem":
      return <RedeemScreen code={view.code} />;
    case "bill":
      return <FoodCounterScreen />;
    case "orders":
      return <FoodOrdersScreen />;
    case "shift":
      return <ShiftScreen />;
  }
}
