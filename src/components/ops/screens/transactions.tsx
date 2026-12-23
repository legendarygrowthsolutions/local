"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Search, Undo2, X } from "lucide-react";
import type { LedgerType, OpsTransaction, OpsTransactionsPage, TransactionKind } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { mayRefund } from "@/lib/ops/tabs";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { cn } from "@/lib/utils";
import { useOpsNav } from "../nav";
import { RefundForm } from "../refund";
import { Card, clock, ErrorNote, fieldCls, KeyButton, rupees, paidWords } from "../ui";

const ALL_DAYS = "all";
const KIND_WORDS: Record<TransactionKind, string> = { all: "Everything", topup: "Top-ups", charge: "Charges", refund: "Refunds" };
const TYPE_WORDS: Record<LedgerType, string> = {
  card_fee: "Card fee", topup: "Top-up", comp_topup: "Complimentary top-up", charge: "Charge", credit_load: "Credit loaded", credit_use: "Credit used",
  refund: "Refund", transfer_in: "Moved from old card", transfer_out: "Moved to new card", adjust: "Adjustment",
};
const pickCls = "h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-semibold outline-none focus:border-brand";
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const itemList = (t: OpsTransaction) => (t.items?.length ? t.items.map((i) => `${i.qty} × ${i.name}`).join(", ") : "");
const title = (t: OpsTransaction) => `${t.orderNo != null ? `#${t.orderNo} · ` : ""}${TYPE_WORDS[t.type]}${itemList(t) ? ` · ${itemList(t)}` : ""}`;
/** Money in rupees, credits as a count; the sign says which way it went for the card. */
const amountText = (t: OpsTransaction) => {
  if (t.type === "card_fee") return rupees(t.collected);
  const n = Math.abs(t.amount);
  return `${t.amount < 0 ? "−" : "+"}${t.money ? rupees(n) : `${n} credit${n === 1 ? "" : "s"}`}`;
};

/**
 * For counters that add balance: every card transaction of the event (top-ups, charges, refunds, credits),
 * the day's totals, search, a kind filter and pages. A charge or a used credit can be refunded to its card.
 */
export function TransactionsScreen() {
  const { path, state, listingId } = useOps();
  const nav = useOpsNav();
  const today = state.sessions.find((s) => s.id === state.todaySessionId);
  const [day, setDay] = useState(today?.day ?? ALL_DAYS);
  const [kind, setKind] = useState<TransactionKind>("all");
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
  useShortcut({ keys: ["/"], label: "Search transactions", run: () => searchBox.current?.focus() });

  const list = useQuery({
    queryKey: ["ops", "transactions", listingId, day, kind, q, page],
    queryFn: () => opsFetch<OpsTransactionsPage>(`${path("transactions")}?${new URLSearchParams({ kind, page: String(page), ...(day !== ALL_DAYS ? { day } : {}), ...(q ? { q } : {}) })}`),
    placeholderData: keepPreviousData,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const [refunding, setRefunding] = useState<OpsTransaction | null>(null);

  if (refunding)
    return (
      <RefundForm
        target={{ id: refunding.id, amount: refunding.money ? refunding.amount : null, summary: `${title(refunding)}${refunding.boothName ? ` · ${refunding.boothName}` : ""}`, cardUid: refunding.cardUid, at: refunding.at }}
        onCancel={() => setRefunding(null)}
        onDone={() => {
          setRefunding(null);
          void list.refetch();
        }}
      />
    );

  const data = list.data;
  const stats = data?.stats;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = !!q || kind !== "all";
  // A refund or a new filter can leave this page past the end: step back to the last one.
  if (data && !list.isPlaceholderData && page > pages) setPage(pages);
  const dayWord = day === ALL_DAYS ? "all days" : state.sessions.find((s) => s.day === day)?.label ?? shortDate(day);
  const workBooths = state.booths.map((b) => b.id);
  const tiles: [string, string, string?][] = [
    ["Money collected", stats ? rupees(stats.collected) : "…", stats && stats.loaded !== stats.collected ? `${rupees(stats.loaded)} loaded on cards` : undefined],
    ["Spent at stalls", stats ? rupees(stats.spent) : "…"],
    ["Refunded", stats ? rupees(stats.refunded) : "…"],
    ["Transactions", stats ? String(stats.count) : "…"],
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate font-display text-2xl font-medium">Transactions</h2>
        <KeyButton variant="secondary" className="h-12 shrink-0" shortcut="r" onClick={() => void list.refetch()} loading={list.isFetching}><RefreshCw className="size-4" /> Refresh</KeyButton>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={`Totals for ${dayWord}, all counters`}>
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="rounded-2xl border border-line bg-surface px-3 py-2.5">
            <dt className="text-xs font-medium text-muted">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
            {sub && <dd className="text-xs text-muted">{sub}</dd>}
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
        <label className="relative col-span-2 sm:col-span-1">
          <span className="sr-only">Search transactions</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
          <input ref={searchBox} value={text} onChange={(e) => setText(e.target.value)} maxLength={60} inputMode="search" autoComplete="off" placeholder="Card, order no., item or remark" className={cn(fieldCls, "h-12 rounded-xl pl-11 pr-11 text-base")} />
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
        <div className="sm:w-40">
          <Select aria-label="Show" value={kind} onChange={(v) => { setKind(v as TransactionKind); setPage(1); }} className={pickCls}>
            {(Object.keys(KIND_WORDS) as TransactionKind[]).map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
          </Select>
        </div>
      </div>

      <Card className="p-0">
        {list.error ? <div className="p-4"><ErrorNote error={list.error} /></div> : !data ? <p className="p-4 text-base text-muted">Loading…</p> : data.rows.length === 0 ? (
          <div className="flex flex-col items-start gap-2 p-4">
            <p className="text-base text-muted">{filtered ? "Nothing matches that." : day === ALL_DAYS ? "No transactions yet." : `No transactions on ${dayWord} yet.`}</p>
            {filtered && <Button variant="secondary" className="h-12" onClick={() => { setText(""); setKind("all"); setPage(1); }}>Clear search and filter</Button>}
          </div>
        ) : (
          <ul className={cn("flex flex-col divide-y divide-line", list.isPlaceholderData && "opacity-60")} aria-busy={list.isFetching}>
            {data.rows.map((t) => {
              const refundable = (t.type === "charge" || t.type === "credit_use") && !t.refund && mayRefund(state.me.permissions, workBooths, t.boothId);
              return (
                <li key={t.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0 text-base">
                    <p className="font-semibold">{title(t)}</p>
                    <p className="text-sm text-muted">
                      {day === ALL_DAYS ? `${shortDate(t.at)}, ` : ""}{clock(t.at)}{t.boothName ? ` · ${t.boothName}` : ""}{t.operatorName ? ` · ${t.operatorName}` : ""}{t.method ? ` · ${t.method === "split" ? paidWords({ method: t.method, cashPart: t.cashPart }, t.collected) : t.method}` : ""}{t.note ? ` · “${t.note}”` : ""}
                    </p>
                    {t.cardUid && <button type="button" onClick={() => nav.go({ tab: "lookup", uid: t.cardUid! })} className="inline-flex h-10 items-center font-mono text-sm font-semibold text-brand underline-offset-4 hover:underline">Card {t.cardUid}</button>}
                    {t.refund && <p className="text-sm font-medium text-warn">Refunded {clock(t.refund.at)}{t.refund.operatorName ? ` by ${t.refund.operatorName}` : ""}{t.refund.note ? `: “${t.refund.note}”` : ""}</p>}
                  </div>
                  <div className="flex shrink-0 flex-row-reverse flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end sm:gap-1">
                    <span className={cn("text-lg font-semibold tabular-nums", t.refund && "text-muted line-through", !t.refund && t.amount > 0 && t.money && "text-free")}>{amountText(t)}</span>
                    {t.refund ? <span className="rounded-full bg-warn-tint px-2 py-0.5 text-xs font-semibold text-warn">Refunded</span> : refundable && <Button variant="secondary" className="h-11" onClick={() => setRefunding(t)}><Undo2 className="size-4" /> Refund</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {data && data.total > 0 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3">
          <Button variant="secondary" className="h-12" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft className="size-4" /> Previous</Button>
          <p className="text-center text-sm text-muted" role="status">Page {Math.min(page, pages)} of {pages} · {data.total} {filtered ? "found" : data.total === 1 ? "transaction" : "transactions"}</p>
          <Button variant="secondary" className="h-12" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight className="size-4" /></Button>
        </nav>
      )}
    </div>
  );
}
