"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Printer, RefreshCw, Search, Undo2, X } from "lucide-react";
import { type BillStatus, type LedgerEntry, type OpsBill, type OpsBillsPage } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { mayRefund } from "@/lib/ops/tabs";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { cn } from "@/lib/utils";
import { useKotPrinter } from "../kot";
import { useOpsNav } from "../nav";
import { RefundForm } from "../refund";
import { Card, clock, ErrorNote, fieldCls, KeyButton, rupees } from "../ui";

const ALL_DAYS = "all";
const STATUS_WORDS: Record<BillStatus, string> = { all: "All bills", paid: "Not refunded", refunded: "Refunded" };
const pickCls = "h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-semibold outline-none focus:border-brand";
const itemList = (b: OpsBill) => (b.items?.length ? b.items.map((i) => `${i.qty} × ${i.name}`).join(", ") : "Custom amount");
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** This stall's bills: the day's totals, then every bill with search, filters and pages. A bill can be reprinted, and refunded (after a confirmation that asks for a reason). */
export function BillsScreen() {
  const { path, state, booth, can, listingId } = useOps();
  const nav = useOpsNav();
  const today = state.sessions.find((s) => s.id === state.todaySessionId);
  const [day, setDay] = useState(today?.day ?? ALL_DAYS);
  const [status, setStatus] = useState<BillStatus>("all");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  // Search as they type, once they pause.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);
  const searchBox = useRef<HTMLInputElement>(null);
  useShortcut({ keys: ["/"], label: "Search bills", run: () => searchBox.current?.focus() });

  const boothId = booth?.id ?? "";
  const refunds = mayRefund(state.me.permissions, state.booths.map((b) => b.id), boothId);
  const bills = useQuery({
    queryKey: ["ops", "bills", listingId, boothId, day, status, q, page],
    queryFn: () => opsFetch<OpsBillsPage>(`${path("bills")}?${new URLSearchParams({ boothId, status, page: String(page), ...(day !== ALL_DAYS ? { day } : {}), ...(q ? { q } : {}) })}`),
    enabled: !!boothId,
    placeholderData: keepPreviousData,
    refetchOnMount: "always",
    staleTime: 0,
  });

  const [refunding, setRefunding] = useState<OpsBill | null>(null);
  const kot = useKotPrinter();
  const prints = !!booth && booth.kotMode !== "off";
  const printOrder = (entry: LedgerEntry) => booth && kot.print({ entry, booth, eventTitle: state.listing.title, staffName: state.me.name });
  const [reprinting, setReprinting] = useState<string | null>(null);
  /** The list doesn't carry the stored order: fetch it, then print it. */
  const reprint = async (id: string) => {
    setReprinting(id);
    try {
      printOrder(await opsFetch<LedgerEntry>(path("ledger", id)));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setReprinting(null);
    }
  };

  if (!booth) return <p className="text-base text-muted">Choose a stall to see its bills.</p>;

  if (refunding)
    return (
      <RefundForm
        target={{ id: refunding.id, amount: refunding.amount, summary: `${refunding.orderNo != null ? `#${refunding.orderNo} · ` : ""}${itemList(refunding)}`, cardUid: refunding.cardUid, at: refunding.at }}
        onCancel={() => setRefunding(null)}
        onDone={(c) => {
          const voided = c.recent.find((r) => r.type === "refund" && r.refId === refunding.id);
          if (prints && voided?.orderNo != null) setTimeout(() => printOrder(voided), 60);
          setRefunding(null);
          void bills.refetch();
        }}
      />
    );

  const data = bills.data;
  const stats = data?.stats;
  const kept = stats ? stats.bills - stats.refundedBills : 0;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = !!q || status !== "all";
  // A refund or a new filter can leave this page past the end: step back to the last one.
  if (data && !bills.isPlaceholderData && page > pages) setPage(pages);
  const dayWord = day === ALL_DAYS ? "all days" : state.sessions.find((s) => s.day === day)?.label ?? shortDate(day);
  const tiles: [string, string, string?][] = stats
    ? [
        ["Sales", rupees(stats.sales), stats.refunded > 0 ? `${rupees(stats.gross)} billed` : undefined],
        ["Bills", String(stats.bills)],
        ["Refunded", rupees(stats.refunded), `${stats.refundedBills} ${stats.refundedBills === 1 ? "bill" : "bills"}`],
        ["Average bill", kept > 0 ? rupees(Math.round(stats.sales / kept)) : "–"],
      ]
    : [];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3">
      {kot.node}
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate font-display text-2xl font-medium">Bills · {booth.name}</h2>
        <KeyButton variant="secondary" className="h-12 shrink-0" shortcut="r" onClick={() => void bills.refetch()} loading={bills.isFetching}><RefreshCw className="size-4" /> Refresh</KeyButton>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={`Totals for ${dayWord}`}>
        {(tiles.length ? tiles : (["Sales", "Bills", "Refunded", "Average bill"].map((l) => [l, "…"]) as [string, string, string?][])).map(([label, value, sub]) => (
          <div key={label} className="rounded-2xl border border-line bg-surface px-3 py-2.5">
            <dt className="text-xs font-medium text-muted">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
            {sub && <dd className="text-xs text-muted">{sub}</dd>}
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
        <label className="relative col-span-2 sm:col-span-1">
          <span className="sr-only">Search bills</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
          <input ref={searchBox} value={text} onChange={(e) => setText(e.target.value)} maxLength={60} inputMode="search" autoComplete="off" placeholder="Order no., card, item or remark" className={cn(fieldCls, "h-12 rounded-xl pl-11 pr-11 text-base")} />
          {text && (
            <button type="button" onClick={() => { setText(""); searchBox.current?.focus(); }} aria-label="Clear search" className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-field"><X className="size-4" /></button>
          )}
        </label>
        <div className="sm:w-40">
          <Select aria-label="Day" value={day} onChange={(v) => { setDay(v); setPage(1); }} className={pickCls}>
            {state.sessions.map((s) => <option key={s.id} value={s.day}>{s.label}{s.id === state.todaySessionId ? " (today)" : ""}</option>)}
            <option value={ALL_DAYS}>All days</option>
          </Select>
        </div>
        <div className="sm:w-44">
          <Select aria-label="Show" value={status} onChange={(v) => { setStatus(v as BillStatus); setPage(1); }} className={pickCls}>
            {(Object.keys(STATUS_WORDS) as BillStatus[]).map((s) => <option key={s} value={s}>{STATUS_WORDS[s]}</option>)}
          </Select>
        </div>
      </div>

      <Card className="p-0">
        {bills.error ? <div className="p-4"><ErrorNote error={bills.error} /></div> : !data ? <p className="p-4 text-base text-muted">Loading…</p> : data.bills.length === 0 ? (
          <div className="flex flex-col items-start gap-2 p-4">
            <p className="text-base text-muted">{filtered ? "No bills match that." : day === ALL_DAYS ? "No bills at this stall yet." : `No bills on ${dayWord} yet.`}</p>
            {filtered && <Button variant="secondary" className="h-12" onClick={() => { setText(""); setStatus("all"); setPage(1); }}>Clear search and filter</Button>}
          </div>
        ) : (
          <ul className={cn("flex flex-col divide-y divide-line", bills.isPlaceholderData && "opacity-60")} aria-busy={bills.isFetching}>
            {data.bills.map((b) => (
              <li key={b.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                <div className="min-w-0 text-base">
                  <p className="font-semibold">{b.orderNo != null && <span className="text-brand-ink">#{b.orderNo} · </span>}{itemList(b)}</p>
                  <p className="text-sm text-muted">
                    {day === ALL_DAYS ? `${shortDate(b.at)}, ` : ""}{clock(b.at)}{b.operatorName ? ` · ${b.operatorName}` : ""}{b.discount ? ` · ${b.discount.name} −${rupees(b.discount.amount)}` : ""}{b.tax && b.tax.gst > 0 ? ` · GST ${rupees(b.tax.gst)}` : ""}{b.note ? ` · “${b.note}”` : ""}
                  </p>
                  {b.cardUid && (can("lookup") ? <button type="button" onClick={() => nav.go({ tab: "lookup", uid: b.cardUid! })} className="inline-flex h-10 items-center font-mono text-sm font-semibold text-brand underline-offset-4 hover:underline">Card {b.cardUid}</button> : <p className="font-mono text-sm text-muted">Card {b.cardUid}</p>)}
                  {b.refund && <p className="text-sm font-medium text-warn">Refunded {clock(b.refund.at)}{b.refund.operatorName ? ` by ${b.refund.operatorName}` : ""}{b.refund.note ? `: “${b.refund.note}”` : ""}</p>}
                </div>
                <div className="flex shrink-0 flex-row-reverse flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end sm:gap-1">
                  <span className={cn("text-lg font-semibold tabular-nums", b.refund && "text-muted line-through")}>{rupees(b.amount)}</span>
                  {b.refund ? <span className="rounded-full bg-warn-tint px-2 py-0.5 text-xs font-semibold text-warn">Refunded</span> : refunds && <Button variant="secondary" className="h-11" onClick={() => setRefunding(b)}><Undo2 className="size-4" /> Refund</Button>}
                  {prints && b.orderNo != null && <Button variant="ghost" className="h-11" loading={reprinting === b.id} onClick={() => void reprint(b.id)} aria-label={`Print ticket for order ${b.orderNo}`}><Printer className="size-4" /> Reprint</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data && data.total > 0 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3">
          <Button variant="secondary" className="h-12" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft className="size-4" /> Previous</Button>
          <p className="text-center text-sm text-muted" role="status">Page {Math.min(page, pages)} of {pages} · {data.total} {data.total === 1 ? "bill" : "bills"}{filtered ? " found" : ""}</p>
          <Button variant="secondary" className="h-12" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight className="size-4" /></Button>
        </nav>
      )}

    </div>
  );
}
