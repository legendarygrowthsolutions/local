"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Printer, RefreshCw, Undo2 } from "lucide-react";
import type { FestivalAuditRow, LedgerEntry, OpsCardView, OpsHandoverRow } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { opsFetch } from "@/lib/ops/api";
import { useOps } from "@/lib/ops/context";
import { useOpsAction } from "@/lib/ops/use-ops-action";
import { useKotPrinter } from "../kot";
import { useOpsNav } from "../nav";
import { Card, clock, ErrorNote, Field, KeyButton, rupees, SectionTitle, signal, UnsureRetry } from "../ui";

const REFUNDABLE = new Set(["charge", "credit_use"]);

/** What I should hand over today, and what I did recently (with refund on a charge when allowed). */
export function ShiftScreen() {
  const { path, state, can, listingId } = useOps();
  const nav = useOpsNav();
  const today = state.sessions.find((s) => s.id === state.todaySessionId);
  const handover = useQuery({ queryKey: ["ops", "handover", listingId, today?.day ?? ""], queryFn: () => opsFetch<OpsHandoverRow[]>(`${path("handover")}${today ? `?day=${today.day}` : ""}`), refetchOnMount: "always", staleTime: 0 });
  const activity = useQuery({ queryKey: ["ops", "activity", listingId], queryFn: () => opsFetch<FestivalAuditRow[]>(`${path("activity")}?limit=40`), refetchOnMount: "always", staleTime: 0 });
  const [refunding, setRefunding] = useState<FestivalAuditRow | null>(null);
  const [note, setNote] = useState("");
  const [refundedIds, setRefundedIds] = useState<string[]>([]);
  const refund = useOpsAction<OpsCardView>();
  const kot = useKotPrinter();
  const anyKot = state.booths.some((b) => b.type === "fnb" && b.kotMode !== "off");
  const printOrder = (entry: LedgerEntry) => {
    const booth = state.booths.find((b) => b.id === entry.boothId && b.kotMode !== "off");
    if (!booth) return void toast.message("That stall doesn't print tickets");
    kot.print({ entry, booth, eventTitle: state.listing.title, staffName: state.me.name });
  };
  const [reprinting, setReprinting] = useState<string | null>(null);
  /** The activity list doesn't carry the order's lines: fetch the order, then print it. */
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

  const mine = (handover.data ?? []).filter((r) => r.operatorId === state.me.userId);
  const others = (handover.data ?? []).filter((r) => r.operatorId !== state.me.userId);
  const sum = (rows: OpsHandoverRow[], k: "cash" | "upi" | "card" | "complimentary" | "count") => rows.reduce((s, r) => s + r[k], 0);
  const reload = () => {
    void handover.refetch();
    void activity.refetch();
  };
  const alreadyRefunded = new Set(refundedIds);

  if (refund.unsure || (refund.state.status === "pending" && refund.state.attempts > 1)) return <div className="mx-auto max-w-md"><UnsureRetry action={refund} what="the refund" /></div>;

  if (refunding)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <Card>
          <SectionTitle>Refund to the card</SectionTitle>
          <p className="text-3xl font-semibold">{refunding.amount !== null ? rupees(Math.abs(refunding.amount)) : "Credit"}</p>
          <p className="text-base text-muted">{refunding.summary} · card <span className="font-mono">{refunding.cardUid ?? "?"}</span> · {clock(refunding.at)}</p>
          <p className="mt-2 text-base">It goes back onto the card. No cash is handed over.</p>
        </Card>
        <Field label="Reason (required)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoFocus placeholder="e.g. Wrong item charged" />
        {refund.error && <ErrorNote error={refund.error} permission="refund" />}
        <KeyButton
          size="lg"
          block
          className="h-16 text-xl"
          shortcut="Enter"
          loading={refund.pending}
          disabled={note.trim().length < 2}
          onClick={() =>
            refund.run(path("ledger", refunding.id, "refund"), { note: note.trim() }, {
              onSuccess: (c) => {
                signal("ok");
                toast.success(`Refunded. Card balance is now ${rupees(c.cash)}`);
                setRefundedIds((ids) => [...ids, refunding.id]);
                const voided = c.recent.find((r) => r.type === "refund" && r.refId === refunding.id);
                if (voided?.orderNo != null) setTimeout(() => state.booths.some((b) => b.id === voided.boothId && b.kotMode !== "off") && printOrder(voided), 60);
                setRefunding(null);
                setNote("");
                refund.reset();
                reload();
              },
              onError: () => signal("bad"),
            })
          }
        >
          Refund
        </KeyButton>
        <KeyButton size="lg" block variant="secondary" shortcut="Escape" disabled={refund.pending} onClick={() => { setRefunding(null); setNote(""); refund.reset(); }}>Cancel</KeyButton>
      </div>
    );

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {kot.node}
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-medium">My shift{today ? ` · ${today.label}` : ""}</h2>
        <KeyButton variant="secondary" className="h-12" shortcut="r" onClick={reload} loading={handover.isFetching || activity.isFetching}><RefreshCw className="size-4" /> Refresh</KeyButton>
      </div>

      <Card>
        <SectionTitle>To hand over</SectionTitle>
        {handover.error ? <ErrorNote error={handover.error} /> : (
          <>
            <p className="text-sm font-medium text-muted">Cash in my drawer</p>
            <p className="text-6xl font-semibold tabular-nums">{rupees(sum(mine, "cash"))}</p>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              {([["UPI", "upi"], ["Card", "card"], ["Complimentary", "complimentary"]] as const).map(([label, k]) => (
                <div key={k} className="rounded-xl bg-field px-2 py-3">
                  <dt className="text-xs font-medium text-muted">{label}</dt>
                  <dd className="text-xl font-semibold tabular-nums">{rupees(sum(mine, k))}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-sm text-muted">{sum(mine, "count")} payments taken{mine.length > 1 ? ` across ${mine.length} booths` : ""}. Complimentary is value given away, not money to hand over.</p>
            {mine.length > 1 && (
              <ul className="mt-2 divide-y divide-line text-base">
                {mine.map((r) => <li key={r.boothId ?? "none"} className="flex justify-between gap-3 py-2"><span>{r.boothName ?? "No booth"}</span><span className="tabular-nums">Cash {rupees(r.cash)} · UPI {rupees(r.upi)} · Card {rupees(r.card)}</span></li>)}
              </ul>
            )}
          </>
        )}
      </Card>

      {others.length > 0 && (
        <Card>
          <SectionTitle>Everyone else today</SectionTitle>
          <ul className="divide-y divide-line text-base">
            {others.map((r) => (
              <li key={`${r.operatorId}|${r.boothId}`} className="flex flex-wrap justify-between gap-x-3 py-2">
                <span className="font-semibold">{r.operatorName ?? "Staff"} <span className="font-normal text-muted">· {r.boothName ?? "No booth"}</span></span>
                <span className="tabular-nums">Cash {rupees(r.cash)} · UPI {rupees(r.upi)} · Card {rupees(r.card)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <SectionTitle>What I did recently</SectionTitle>
        {activity.error ? <ErrorNote error={activity.error} /> : (activity.data ?? []).length === 0 ? <p className="text-base text-muted">{activity.isLoading ? "Loading…" : "Nothing yet"}</p> : (
          <ul className="flex flex-col divide-y divide-line">
            {(activity.data ?? []).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 text-base">
                  <p className="font-semibold">{r.summary}</p>
                  <p className="text-sm text-muted">
                    {clock(r.at)}{r.boothName ? ` · ${r.boothName}` : ""}{r.method ? ` · ${r.method}` : ""}{r.bookingCode ? ` · ${r.bookingCode}` : ""}{r.note ? ` · “${r.note}”` : ""}
                  </p>
                  {r.cardUid && can("lookup") && <button type="button" onClick={() => nav.go({ tab: "lookup", uid: r.cardUid! })} className="mt-1 inline-flex h-12 items-center font-mono text-sm font-semibold text-brand underline-offset-4 hover:underline">Card {r.cardUid}</button>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {r.amount !== null && <span className="text-lg font-semibold tabular-nums">{r.amount < 0 ? "−" : ""}{rupees(Math.abs(r.amount))}</span>}
                  {anyKot && r.orderNo != null && <Button variant="ghost" className="h-12" loading={reprinting === r.id} onClick={() => void reprint(r.id)} aria-label={`Print ticket for order ${r.orderNo}`}><Printer className="size-4" /> {r.kind === "refund" ? "VOID slip" : "Reprint"}</Button>}
                  {can("refund") && REFUNDABLE.has(r.kind) && (alreadyRefunded.has(r.id) ? <span className="text-sm font-semibold text-warn">Refunded</span> : <Button variant="secondary" className="h-12" onClick={() => { setNote(""); setRefunding(r); }}><Undo2 className="size-4" /> Refund</Button>)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
