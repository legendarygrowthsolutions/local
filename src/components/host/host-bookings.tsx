"use client";

import { Select } from "@/components/ui/select";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Download, FileUp, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import type { HostAccess, HostSettings } from "@/contracts";
import { useCheckIn, useHostBookings, useMarkPaid } from "@/lib/api/host-hooks";
import { BookingActionsSheet } from "./booking-actions-sheet";
import { RecordBookingSheet } from "./record-booking-sheet";
import { Chip } from "@/components/ui/chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { formatINR } from "@/lib/pricing";
import { formatRange } from "@/lib/time";
import { cn } from "@/lib/utils";
import { BookingStatusPill, maskPhone } from "./bits";

const WHEN = [
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
];

/** `fixedTarget`: one event's bookings only (the event workspace), without the listing filter. `importHref`: where to bring in bookings sold elsewhere from a sheet. */
export function HostBookings({ access, settings, fixedTarget, importHref }: { access: HostAccess; settings: HostSettings; fixedTarget?: string; importHref?: string }) {
  const money = access.money;
  const sp = useSearchParams();
  const [when, setWhen] = useState(sp.get("when") ?? "upcoming");
  const [target, setTarget] = useState(fixedTarget ?? sp.get("target") ?? "");
  const [source, setSource] = useState(sp.get("source") ?? "");
  const [due, setDue] = useState(sp.get("due") === "1");
  const [pay, setPay] = useState(sp.get("pay") ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const [record, setRecord] = useState(false);
  const canRecord = settings.hostBookings.enabled && access.record;
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput), 250);
    return () => clearTimeout(t);
  }, [qInput]);
  const { data, error, isPending, isFetching, refetch } = useHostBookings({ when, target: target || undefined, q: q || undefined, source: source || undefined, due: due ? "1" : undefined, pay: pay || undefined });
  const checkIn = useCheckIn();

  const exportCsv = () => {
    if (!data) return;
    const head = ["Code", "Name", "Phone", "Listing", "Items", "Starts", "Status", "Source", "Payment", ...(money ? ["Amount", "Due"] : []), "Tags"];
    const lines = data.items.map((b) => [b.code, b.customer, b.phone, b.title, b.label, b.startsAt, b.status, b.source, b.paymentMethod === "split" ? "cash + upi" : b.paymentMethod ?? "", ...(money ? [String(b.amount ?? ""), String(b.amountDue ?? "")] : []), (b.memberTags ?? []).join(", ")]);
    const csv = [head, ...lines].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `bookings-${when}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // Inside one event the listing name is the same on every row, and so is the time when it has a single session.
  const showTitle = !fixedTarget;
  const showWhen = !fixedTarget || new Set(data?.items.map((b) => b.startsAt)).size > 1;
  const cols = showTitle
    ? "md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_140px_90px_110px_minmax(120px,auto)]"
    : showWhen
      ? "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_140px_90px_110px_minmax(120px,auto)]"
      : "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_90px_110px_minmax(120px,auto)]";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {WHEN.map((w) => (
          <Chip key={w.id} active={when === w.id} onClick={() => setWhen(w.id)}>
            {w.label}
          </Chip>
        ))}
        {!fixedTarget && (
          <Select value={target} onChange={(val) => setTarget(val)} className="h-10 max-w-64 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold outline-none" aria-label="Filter by listing">
            <option value="">All listings</option>
            {data?.targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </Select>
        )}
        <label className="relative ml-auto min-w-40 flex-1 md:max-w-xs">
          <span className="sr-only">Search bookings</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Name, phone or code" className="h-10 w-full rounded-full border border-line-strong bg-surface pl-10 pr-4 text-sm outline-none focus:border-brand" />
        </label>
        {/* Kept together so Record never ends up alone on a line. */}
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="sm" onClick={exportCsv} disabled={!data?.items.length} className="h-10 rounded-full">
            <Download className="size-4" /> CSV
          </Button>
          {importHref && (
            <Button asChild variant="secondary" size="sm" className="h-10 rounded-full">
              <Link href={importHref}>
                <FileUp className="size-4" /> Import
              </Link>
            </Button>
          )}
          {canRecord && (
            <Button size="sm" onClick={() => setRecord(true)} className="h-10 rounded-full">
              <Plus className="size-4" /> Record
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip active={source === ""} onClick={() => setSource("")} className="h-8 text-[13px]">All sources</Chip>
        <Chip active={source === "online"} onClick={() => setSource("online")} className="h-8 text-[13px]">Online</Chip>
        <Chip active={source === "host"} onClick={() => setSource("host")} className="h-8 text-[13px]">Recorded at venue</Chip>
        {(importHref || source === "import") && <Chip active={source === "import"} onClick={() => setSource("import")} className="h-8 text-[13px]">Imported</Chip>}
        <Chip active={pay === "venue"} onClick={() => setPay(pay === "venue" ? "" : "venue")} className="h-8 text-[13px]">Pay at venue</Chip>
        {money && (
          <Chip active={due} onClick={() => setDue(!due)} className="h-8 text-[13px]">Amount due</Chip>
        )}
      </div>
      <p className="text-sm text-muted" aria-live="polite">
        {data ? `${data.total} bookings${data.total > data.items.length ? ` · showing first ${data.items.length}` : ""}` : " "}
        {isFetching && !isPending ? " · updating" : ""}
      </p>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      ) : !data.items.length ? (
        <EmptyState title="No bookings here" body={when === "today" ? "Nobody's booked for today yet." : "Try another filter."} />
      ) : (
        <div className="overflow-hidden rounded-[20px] border border-line bg-surface">
          <ul className="divide-y divide-line">
            {data.items.map((b) => (
              <li key={b.id} className={cn("grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-field/40 md:px-5", cols)} onClick={() => setOpen(b.id)}>
                <div className="min-w-0">
                  <p className="line-clamp-2 break-words font-semibold">{b.customer}</p>
                  {(b.source === "host" || b.payAtVenue || (b.amountDue ?? 0) > 0 || b.rescheduledCount > 0) && (
                    <p className="flex flex-wrap gap-1 py-0.5 text-[11px] font-semibold leading-4 [&>span]:whitespace-nowrap [&>span]:rounded [&>span]:px-1">
                      {b.source === "host" && (b.imported ? <span className="max-w-full truncate bg-field text-muted">{b.soldVia ? `VIA ${b.soldVia.toUpperCase()}` : "IMPORTED"}</span> : <span className="bg-field text-muted">DESK</span>)}
                      {b.dueAtVenue && <span className="bg-urgent-tint text-urgent">CASH AT VENUE{b.amountDue !== null ? ` ${formatINR(b.amountDue)}` : ""}</span>}
                      {b.payAtVenue && !b.dueAtVenue && b.status !== "no_show" && <span className="bg-free-tint text-free">Paid at venue</span>}
                      {!b.payAtVenue && b.amountDue !== null && b.amountDue > 0 && <span className="bg-warn-tint text-warn">DUE {formatINR(b.amountDue)}</span>}
                      {b.rescheduledCount > 0 && <span className="bg-field text-muted">Moved</span>}
                    </p>
                  )}
                  <p className="truncate text-xs text-muted">
                    {maskPhone(b.phone) || "No number"} · <span className="font-mono">{b.code}</span>
                  </p>
                </div>
                <div className="min-w-0 max-md:col-span-2 max-md:row-start-2">
                  {showTitle ? (
                    <>
                      <p className="truncate text-sm" title={b.title}>
                        {b.title}
                      </p>
                      <p className="line-clamp-2 text-xs text-muted">{b.label}</p>
                    </>
                  ) : (
                    <p className="line-clamp-2 text-sm">{b.label}</p>
                  )}
                </div>
                {showWhen && (
                  <span className="text-sm max-md:hidden">
                    {b.whenLabel.split(" · ")[0]}
                    <span className="block text-xs text-muted">{formatRange(b.startsAt, b.endsAt)}</span>
                  </span>
                )}
                <span className="text-sm tabular-nums max-md:hidden">{money && b.amount !== null ? formatINR(b.amount) : `${b.qty}×`}</span>
                <span className="justify-self-end md:justify-self-start">
                  <BookingStatusPill status={b.status} />
                </span>
                <span className="flex flex-wrap items-center gap-1.5 max-md:col-span-2 md:justify-end md:justify-self-end">
                  {b.dueAtVenue && (b.status === "confirmed" || b.status === "checked_in") && <MarkPaidButton id={b.id} customer={b.customer} />}
                  {b.status === "confirmed" && when !== "past" ? (
                    <Button
                      size="sm"
                      variant="soft"
                      loading={checkIn.isPending && checkIn.variables === b.code}
                      onClick={(e) => {
                        e.stopPropagation();
                        checkIn.mutate(b.code, {
                          onSuccess: (r) => (r.result === "ok" ? toast.success(`${b.customer} checked in`) : toast(r.message)),
                          onError: (e) => toast.error(e.message),
                        });
                      }}
                    >
                      Check in
                    </Button>
                  ) : (
                    <span className="text-xs text-muted max-md:hidden">{b.qty} {b.kind === "venue" ? "court" : "×"}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <BookingActionsSheet id={open} onClose={() => setOpen(null)} />
      <RecordBookingSheet open={record} onOpenChange={setRecord} settings={settings} access={access} eventId={fixedTarget} />
    </div>
  );
}

/** One tap at the desk: the guest handed over the cash. */
function MarkPaidButton({ id, customer }: { id: string; customer: string }) {
  const m = useMarkPaid(id);
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={m.isPending}
      onClick={(e) => {
        e.stopPropagation();
        m.mutate({ method: "cash" }, { onSuccess: (r) => toast.success(`${formatINR(r.amount)} collected from ${customer}`), onError: (e) => toast.error(e.message) });
      }}
    >
      Mark paid
    </Button>
  );
}
