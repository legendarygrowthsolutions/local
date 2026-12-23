"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Printer, RefreshCw, Search, Undo2, X } from "lucide-react";
import type { OpsFoodBill, OpsFoodBillsPage } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { useShortcut } from "@/lib/ops/use-shortcuts";
import { cn } from "@/lib/utils";
import { kotJobsOf, useKotPrinter } from "../kot";
import { Card, clock, ErrorNote, Field, fieldCls, KeyButton, MemberTags, methodLabel, rupees, SectionTitle, signal, UnsureRetry, paidWords } from "../ui";

const ALL_DAYS = "all";
type Status = "all" | "paid" | "refunded";
const STATUS_WORDS: Record<Status, string> = { all: "All bills", paid: "Not cancelled", refunded: "Cancelled" };
const pickCls = "h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-semibold outline-none focus:border-brand";
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const lines = (p: OpsFoodBill["parts"][number]) => p.items.map((i) => `${i.qty} × ${i.name}`).join(", ");

/**
 * Food-counter bills. At the billing counter: every bill it made, with its totals by payment method,
 * reprint and cancel. At a food stall: the orders the counter sent to this kitchen (its part of each
 * bill only), to reprint a kitchen ticket.
 */
export function FoodOrdersScreen() {
  const { path, state, booth, can, listingId } = useOps();
  const today = state.sessions.find((s) => s.id === state.todaySessionId);
  const [day, setDay] = useState(today?.day ?? ALL_DAYS);
  const [status, setStatus] = useState<Status>("all");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);
  const searchBox = useRef<HTMLInputElement>(null);
  useShortcut({ keys: ["/"], label: "Search orders", run: () => searchBox.current?.focus() });

  const boothId = booth?.id ?? "";
  const counter = booth?.type === "billing";
  const bills = useQuery({
    queryKey: ["ops", "food-bills", listingId, boothId, day, status, q, page],
    queryFn: () => opsFetch<OpsFoodBillsPage>(`${path("food", "bills")}?${new URLSearchParams({ boothId, status, page: String(page), ...(day !== ALL_DAYS ? { day } : {}), ...(q ? { q } : {}) })}`),
    enabled: !!boothId,
    placeholderData: keepPreviousData,
    refetchOnMount: "always",
    staleTime: 0,
    // A stall watches for orders coming from the counter.
    refetchInterval: counter ? false : 20_000,
  });

  const kot = useKotPrinter();
  const prints = !!booth && booth.kotMode !== "off";
  const print = (b: OpsFoodBill) => {
    if (!booth) return;
    const stalls = counter ? state.foodStalls : [booth];
    kot.printAll([
      ...(counter && booth.receiptMode !== "off" ? [{ bill: { bill: b, eventTitle: state.listing.title, staffName: state.me.name } }] : []),
      ...kotJobsOf(b, stalls, state.listing.title, state.me.name).map((k) => ({ kot: k })),
    ]);
  };

  const [cancelling, setCancelling] = useState<OpsFoodBill | null>(null);

  if (!booth) return <p className="text-base text-muted">Choose the billing counter or a food stall to see its orders.</p>;

  if (cancelling)
    return (
      <>
        {kot.node}
        <CancelForm
          bill={cancelling}
          onCancel={() => setCancelling(null)}
          onDone={(b) => {
            // The kitchens get a VOID ticket each.
            if (prints) setTimeout(() => kot.printAll(kotJobsOf(b, state.foodStalls, state.listing.title, state.me.name).map((k) => ({ kot: k }))), 60);
            setCancelling(null);
            void bills.refetch();
          }}
        />
      </>
    );

  const data = bills.data;
  const stats = data?.stats;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = !!q || status !== "all";
  if (data && !bills.isPlaceholderData && page > pages) setPage(pages);
  const dayWord = day === ALL_DAYS ? "all days" : state.sessions.find((s) => s.day === day)?.label ?? shortDate(day);
  const mayCancel = counter && (can("refund") || can("bill"));
  const paid = (m: string) => stats?.byMethod.find((x) => x.method === m)?.amount ?? 0;
  const tiles: [string, string, string?][] = !stats
    ? []
    : counter
      ? [
          ["Sales", rupees(stats.sales), `${stats.bills - stats.cancelledBills} ${stats.bills - stats.cancelledBills === 1 ? "bill" : "bills"}`],
          ["Cash", rupees(paid("cash"))],
          ["UPI", rupees(paid("upi"))],
          ["Card", rupees(paid("card"))],
          ["Cancelled", rupees(stats.cancelled), `${stats.cancelledBills} ${stats.cancelledBills === 1 ? "bill" : "bills"}`],
        ]
      : [
          ["Sales from the counter", rupees(stats.sales)],
          ["Orders", String(stats.bills - stats.cancelledBills)],
          ["Cancelled", rupees(stats.cancelled), `${stats.cancelledBills} ${stats.cancelledBills === 1 ? "order" : "orders"}`],
        ];
  const word = counter ? "bills" : "orders";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3">
      {kot.node}
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate font-display text-2xl font-medium">{counter ? "Bills" : "Counter orders"} · {booth.name}</h2>
        <KeyButton variant="secondary" className="h-12 shrink-0" shortcut="r" onClick={() => void bills.refetch()} loading={bills.isFetching}><RefreshCw className="size-4" /> Refresh</KeyButton>
      </div>
      {!counter && <p className="text-base text-muted">Orders billed at the food counter for this stall. The money was taken at the counter.</p>}

      {tiles.length > 0 && (
        <dl className={cn("grid grid-cols-2 gap-2", counter ? "sm:grid-cols-5" : "sm:grid-cols-3")} aria-label={`Totals for ${dayWord}`}>
          {tiles.map(([label, value, sub]) => (
            <div key={label} className="rounded-2xl border border-line bg-surface px-3 py-2.5">
              <dt className="text-xs font-medium text-muted">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
              {sub && <dd className="text-xs text-muted">{sub}</dd>}
            </div>
          ))}
        </dl>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
        <label className="relative col-span-2 sm:col-span-1">
          <span className="sr-only">Search {word}</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
          <input ref={searchBox} value={text} onChange={(e) => setText(e.target.value)} maxLength={60} inputMode="search" autoComplete="off" placeholder={counter ? "Bill no., guest, number or item" : "Order no. or item"} className={cn(fieldCls, "h-12 rounded-xl pl-11 pr-11 text-base")} />
          {text && <button type="button" onClick={() => { setText(""); searchBox.current?.focus(); }} aria-label="Clear search" className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-field"><X className="size-4" /></button>}
        </label>
        <div className="sm:w-40">
          <Select aria-label="Day" value={day} onChange={(v) => { setDay(v); setPage(1); }} className={pickCls}>
            {state.sessions.map((s) => <option key={s.id} value={s.day}>{s.label}{s.id === state.todaySessionId ? " (today)" : ""}</option>)}
            <option value={ALL_DAYS}>All days</option>
          </Select>
        </div>
        <div className="sm:w-44">
          <Select aria-label="Show" value={status} onChange={(v) => { setStatus(v as Status); setPage(1); }} className={pickCls}>
            {(Object.keys(STATUS_WORDS) as Status[]).map((s) => <option key={s} value={s}>{STATUS_WORDS[s]}</option>)}
          </Select>
        </div>
      </div>

      <Card className="p-0">
        {bills.error ? <div className="p-4"><ErrorNote error={bills.error} /></div> : !data ? <p className="p-4 text-base text-muted">Loading…</p> : data.bills.length === 0 ? (
          <div className="flex flex-col items-start gap-2 p-4">
            <p className="text-base text-muted">{filtered ? `No ${word} match that.` : day === ALL_DAYS ? `No ${word} yet.` : `No ${word} on ${dayWord} yet.`}</p>
            {filtered && <Button variant="secondary" className="h-12" onClick={() => { setText(""); setStatus("all"); setPage(1); }}>Clear search and filter</Button>}
          </div>
        ) : (
          <ul className={cn("flex flex-col divide-y divide-line", bills.isPlaceholderData && "opacity-60")} aria-busy={bills.isFetching}>
            {data.bills.map((b) => {
              const amount = counter ? b.total : b.parts.reduce((s, p) => s + p.total, 0);
              return (
                <li key={b.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0 text-base">
                    {counter ? (
                      <>
                        <p className="font-semibold"><span className="text-brand-ink">Bill #{b.billNo}</span> · {b.guestName ?? "Walk-in"}{b.phone ? <span className="font-normal text-muted"> · {b.phone}</span> : null}</p>
                        <ul className="text-sm">
                          {b.parts.map((p) => <li key={p.id} className="[overflow-wrap:anywhere]"><b>{p.boothName} #{p.orderNo}</b>: {lines(p)}</li>)}
                        </ul>
                      </>
                    ) : (
                      b.parts.map((p) => <p key={p.id} className="font-semibold [overflow-wrap:anywhere]"><span className="text-brand-ink">#{p.orderNo}</span> · {lines(p)}</p>)
                    )}
                    <MemberTags tags={b.memberTags} className="mt-1" />
                    <p className="text-sm text-muted">
                      {day === ALL_DAYS ? `${shortDate(b.createdAt)}, ` : ""}{clock(b.createdAt)}
                      {counter ? ` · ${b.method === "split" ? paidWords(b, b.total) : methodLabel(b.method)}` : ` · counter bill #${b.billNo}`}
                      {b.operatorName ? ` · ${b.operatorName}` : ""}
                      {counter && b.discount > 0 ? ` · ${b.manual ? `discount by hand (“${b.manual.note}”)` : b.parts.find((p) => p.discount)?.discount?.name ?? "discount"} −${rupees(b.discount)}` : ""}
                      {b.note ? ` · “${b.note}”` : ""}
                    </p>
                    {b.refund && <p className="text-sm font-medium text-warn">Cancelled {clock(b.refund.at)}{b.refund.operatorName ? ` by ${b.refund.operatorName}` : ""}{b.refund.note ? `: “${b.refund.note}”` : ""}</p>}
                  </div>
                  {/* Phones: amount and buttons in a row under the bill, so the items get the full width. */}
                  <div className="flex shrink-0 flex-row-reverse flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end sm:gap-1">
                    <span className={cn("text-lg font-semibold tabular-nums", b.refund && "text-muted line-through")}>{rupees(amount)}</span>
                    {b.refund ? <span className="rounded-full bg-warn-tint px-2 py-0.5 text-xs font-semibold text-warn">Cancelled</span> : mayCancel && <Button variant="secondary" className="h-11" onClick={() => setCancelling(b)}><Undo2 className="size-4" /> Cancel bill</Button>}
                    {prints && <Button variant="ghost" className="h-11" onClick={() => print(b)} aria-label={`Print ${counter ? `bill ${b.billNo}` : `ticket for counter bill ${b.billNo}`}`}><Printer className="size-4" /> Reprint</Button>}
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
          <p className="text-center text-sm text-muted" role="status">Page {Math.min(page, pages)} of {pages} · {data.total} {data.total === 1 ? word.slice(0, -1) : word}{filtered ? " found" : ""}</p>
          <Button variant="secondary" className="h-12" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight className="size-4" /></Button>
        </nav>
      )}
    </div>
  );
}

/** Cancel a whole bill: asks why, sends it once, and says how the money goes back. */
function CancelForm({ bill, onDone, onCancel }: { bill: OpsFoodBill; onDone: (b: OpsFoodBill) => void; onCancel: () => void }) {
  const { path } = useOps();
  const [note, setNote] = useState("");
  const cancel = useOpsAction<OpsFoodBill>();

  if (cancel.unsure || (cancel.state.status === "pending" && cancel.state.attempts > 1)) return <div className="mx-auto max-w-md"><UnsureRetry action={cancel} what="the cancellation" /></div>;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <Card>
        <SectionTitle>Cancel bill #{bill.billNo}</SectionTitle>
        <p className="text-3xl font-semibold">{rupees(bill.total)}</p>
        <p className="text-base text-muted">{bill.guestName ?? "Walk-in"} · {clock(bill.createdAt)} · {bill.parts.map((p) => `${p.boothName} #${p.orderNo}`).join(", ")}</p>
        <p className="mt-2 text-base">{bill.total > 0 ? bill.method === "split" ? `Hand ${paidWords(bill, bill.total)} back. ` : `Hand ${rupees(bill.total)} back by ${methodLabel(bill.method)}. ` : ""}The whole bill is cancelled, at every stall on it.</p>
      </Card>
      <Field label="Reason (required)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoFocus placeholder="e.g. Wrong item billed" />
      {cancel.error && <ErrorNote error={cancel.error} permission="refund" />}
      <KeyButton
        size="lg"
        block
        className="h-16 text-xl"
        shortcut="Enter"
        loading={cancel.pending}
        disabled={note.trim().length < 2}
        onClick={() =>
          cancel.run(path("food", "bills", bill.id, "refund"), { note: note.trim() }, {
            onSuccess: (b) => {
              signal("ok");
              toast.success(`Bill #${b.billNo} cancelled`);
              onDone(b);
            },
            onError: () => signal("bad"),
          })
        }
      >
        Cancel the bill
      </KeyButton>
      <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={cancel.pending} onClick={onCancel}>Keep the bill</KeyButton>
    </div>
  );
}
