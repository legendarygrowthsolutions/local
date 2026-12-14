"use client";

import { Select } from "@/components/ui/select";
import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { FestivalAuditRow, FestivalStats } from "@/contracts";
import { api, qs } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/ui/states";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, Section, inr } from "./bits";

const PAGE = 20;
/** The same groups the server knows (`AUDIT_GROUPS` in services/festival/stats). */
const TYPES: [string, string][] = [["", "Everything"], ["topups", "Top-ups"], ["charges", "Charges"], ["refunds", "Refunds"], ["admissions", "Admissions"], ["credits", "Credits"], ["sales", "Counter sales"], ["cards", "Cards"], ["setup", "Setup changes"]];
const TONE: Record<string, string> = { charge: "bg-tint text-brand-ink", topup: "bg-free-tint text-free", comp_topup: "bg-warn-tint text-warn", refund: "bg-urgent-tint text-urgent", admit: "bg-free-tint text-free", entry_tap: "bg-free-tint text-free", sale: "bg-tint text-brand-ink" };
const KIND: Record<string, string> = {
  topup: "Top-up", comp_topup: "Complimentary", charge: "Charge", refund: "Refund", card_fee: "Card fee", credit_load: "Credit", credit_use: "Credit", transfer_in: "Card", transfer_out: "Card", adjust: "Adjustment",
  admit: "Gate", entry_tap: "Gate", entry_load: "Credit", load_card: "Credit", use: "Credit", sale: "Sale", card_issued: "Card", card_blocked: "Card", card_unblocked: "Card", card_replaced: "Card",
};
const kindLabel = (k: string) => KIND[k] ?? (k.startsWith("setup.") ? "Setup" : "Other");
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const select = "h-10 min-w-0 rounded-full border border-line-strong bg-surface px-3 text-sm font-semibold outline-none focus:border-brand";

interface Answer { rows: FestivalAuditRow[]; money: boolean; options?: { booths: { id: string; name: string }[]; operators: { id: string; name: string }[] } }

/**
 * The event's activity log: every top-up, charge, refund, admission, credit, counter sale, card and
 * setup change, newest first. Follows the dashboard's day unless a day is picked here.
 */
export function FestivalActivityLog({ endpoint, day: dashboardDay, days }: { endpoint: string; day: string | null; days: FestivalStats["days"] }) {
  const [ownDay, setOwnDay] = useState<string | null | undefined>(undefined);
  const day = ownDay === undefined ? dashboardDay : ownDay;
  const [kind, setKind] = useState("");
  const [boothId, setBoothId] = useState("");
  const [operatorId, setOperatorId] = useState("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 350);
    return () => clearTimeout(t);
  }, [typed]);
  const filters = { day, kind, boothId, operatorId, q };
  const filterKey = JSON.stringify(filters);
  const [seenKey, setSeenKey] = useState(filterKey);
  if (seenKey !== filterKey) {
    // A changed filter starts again from the newest row.
    setSeenKey(filterKey);
    setPage(0);
  }

  const { data: options } = useQuery({ queryKey: ["festival-audit-options", endpoint] as const, queryFn: async () => (await api<Answer>(`${endpoint}${qs({ options: 1, limit: 1 })}`)).options, staleTime: 60_000 });
  // One extra row tells us whether there is a next page.
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ["festival-audit", endpoint, filters, page] as const,
    queryFn: ({ signal }) => api<Answer>(`${endpoint}${qs({ ...filters, limit: PAGE + 1, offset: page * PAGE })}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: page === 0 ? 30_000 : false,
  });
  const rows = data?.rows.slice(0, PAGE) ?? [];
  const hasNext = (data?.rows.length ?? 0) > PAGE;
  const filtered = !!(kind || boothId || operatorId || q || day);

  return (
    <Section title="Activity log" sub="Everything staff and the setup screens did, newest first">
      <div className="grid grid-cols-2 gap-2 border-b border-line px-4 py-3 md:flex md:flex-wrap md:px-5">
        <label className="relative col-span-2 md:w-64">
          <span className="sr-only">Search by card number, booking code or phone</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Card, booking code or phone" className="h-10 w-full rounded-full border border-line-strong bg-surface pl-10 pr-3 text-sm outline-none focus:border-brand" />
        </label>
        <Select aria-label="Day" className={select} value={day ?? ""} onChange={(val) => setOwnDay(val || null)}>
          <option value="">All days</option>
          {days.map((d) => <option key={d.day} value={d.day}>{d.label}</option>)}
        </Select>
        <Select aria-label="Type" className={select} value={kind} onChange={(val) => setKind(val)}>
          {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Select aria-label="Booth" className={select} value={boothId} onChange={(val) => setBoothId(val)}>
          <option value="">Every booth</option>
          {options?.booths.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Select aria-label="Staff" className={select} value={operatorId} onChange={(val) => setOperatorId(val)}>
          <option value="">Everyone</option>
          {options?.operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      </div>

      {error && !data ? (
        <div className="p-4"><ErrorState error={error} onRetry={() => refetch()} /></div>
      ) : isPending ? (
        <div className="p-4"><Skeleton className="h-64" /></div>
      ) : rows.length === 0 ? (
        <Empty>{filtered ? "Nothing matches these filters." : "Nothing has happened yet. Every top-up, charge, refund, admission, counter sale and price change will be listed here with who did it and where."}</Empty>
      ) : (
        <ol className={cn("divide-y divide-line", isFetching && "opacity-70")}>
          {rows.map((r) => (
            <li key={r.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-4 py-3 text-sm md:px-5">
              <p className="min-w-0">
                <span className={cn("mr-2 inline-flex h-5 items-center rounded px-1.5 text-[11px] font-semibold", TONE[r.kind] ?? "bg-field text-muted")}>{kindLabel(r.kind)}</span>
                <span className="font-semibold">{r.summary}</span>
              </p>
              <p className="text-right font-semibold tabular-nums">{r.amount !== null && r.amount !== 0 ? `${r.amount < 0 ? "−" : "+"}${inr(Math.abs(r.amount))}` : ""}</p>
              <p className="col-span-2 flex flex-wrap gap-x-2 text-xs text-muted">
                <time dateTime={r.at} className="tabular-nums">{when(r.at)}</time>
                {r.operatorName && <span>· {r.operatorName}</span>}
                {r.boothName && <span>· {r.boothName}</span>}
                {r.cardUid && <span>· Card {r.cardUid}</span>}
                {r.bookingCode && <span>· {r.bookingCode}</span>}
                {r.memberTags?.length ? <span className="font-semibold text-brand-ink">· {r.memberTags.join(", ")}</span> : null}
                {r.note && <span className="text-ink">· “{r.note}”</span>}
              </p>
            </li>
          ))}
        </ol>
      )}

      {/* Always under a list with rows, so it is clear where the log ends: the buttons grey out when there is nowhere to go. */}
      {(page > 0 || rows.length > 0) && (
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm md:px-5">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="inline-flex h-10 items-center gap-1 rounded-full border border-line-strong px-4 font-semibold disabled:opacity-40">
            <ChevronLeft className="size-4" /> Newer
          </button>
          <span className="text-muted tabular-nums">{rows.length ? `${page * PAGE + 1}–${page * PAGE + rows.length}${hasNext ? "" : ` of ${page * PAGE + rows.length}`}` : "No more"}</span>
          <button type="button" disabled={!hasNext} onClick={() => setPage((p) => p + 1)} className="inline-flex h-10 items-center gap-1 rounded-full border border-line-strong px-4 font-semibold disabled:opacity-40">
            Older <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    </Section>
  );
}
