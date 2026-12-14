"use client";

import { Select } from "@/components/ui/select";
import { useState } from "react";
import { Ban, CalendarRange, Lock, Plus, Zap } from "lucide-react";
import { toast } from "sonner";
import type { HostAccess, HostSettings } from "@/contracts";
import { useAddBlock, useRemoveBlock, useSchedule, type ScheduleSlot } from "@/lib/api/host-hooks";
import { BookingActionsSheet } from "./booking-actions-sheet";
import { BulkSheet } from "./bulk-sheet";
import { RecordBookingSheet, type RecordPreset } from "./record-booking-sheet";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { dateStripParts, formatDate, formatMins, todayIST } from "@/lib/time";
import { formatINR } from "@/lib/pricing";
import { cn } from "@/lib/utils";

const REASONS = ["Maintenance", "Walk-in", "Coaching", "Private event"];

export function CourtCalendar({ access, settings }: { access: HostAccess; settings: HostSettings }) {
  const money = access.money;
  const [venue, setVenue] = useState<string | undefined>();
  const [date, setDate] = useState<string | undefined>();
  const { data, error, isPending, isFetching, refetch } = useSchedule(venue, date);
  const add = useAddBlock();
  const remove = useRemoveBlock();
  const [sel, setSel] = useState<{ resourceId: string; resourceName: string; slot: ScheduleSlot; hours: number } | null>(null);
  const [reason, setReason] = useState(REASONS[0]);
  const [record, setRecord] = useState<RecordPreset | null>(null);
  const [recordOpen, setRecordOpen] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const canRecord = settings.hostBookings.enabled && access.record;
  const openRecord = (preset: RecordPreset | null) => {
    setRecord(preset);
    setRecordOpen(true);
  };

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isPending) return <Skeleton className="h-[480px] rounded-[20px]" />;
  if (!data) return <EmptyState title="No venues yet" body="Create a courts listing to manage slots here." />;

  const allStarts = [...new Set(data.resources.flatMap((r) => r.slots.map((s) => s.startMins)))].sort((a, b) => a - b);
  const today = todayIST();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {data.venues.length > 1 && (
          <Select value={data.venueId} onChange={(val) => setVenue(val)} className="h-10 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold outline-none" aria-label="Venue">
            {data.venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        )}
        <div className="no-scrollbar flex flex-1 gap-1.5 overflow-x-auto" role="radiogroup" aria-label="Date">
          {data.dates.map((d) => {
            const p = dateStripParts(d);
            const on = d === data.date;
            return (
              <button key={d} role="radio" aria-checked={on} onClick={() => setDate(d)} className={cn("flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-xl border text-center", on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface")}>
                <span className={cn("text-[11px] font-semibold", on ? "text-on-brand/90" : "text-muted")}>{d === today ? "Today" : p.weekday}</span>
                <span className="text-sm font-semibold">{p.day}</span>
              </button>
            );
          })}
        </div>
        {canRecord && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" className="h-10 rounded-full" onClick={() => setBulk(true)}>
              <CalendarRange className="size-4" /> Bulk
            </Button>
            <Button size="sm" className="h-10 rounded-full" onClick={() => openRecord({ venueId: data.venueId, date: data.date })}>
              <Plus className="size-4" /> Record booking
            </Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
        <Legend cls="border border-line-strong bg-surface" label="Free" />
        <Legend cls="bg-tint" label="Booked" />
        <Legend cls="bg-free-tint" label="Checked in" />
        <Legend cls="bg-[repeating-linear-gradient(45deg,var(--color-field),var(--color-field)_4px,var(--color-line-strong)_4px,var(--color-line-strong)_8px)]" label="Blocked" />
        <span className="inline-flex items-center gap-1">
          <Zap className="size-3" /> Peak
        </span>
        {isFetching && <span>Updating…</span>}
      </div>
      <div className="overflow-x-auto rounded-[20px] border border-line bg-surface">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 w-20 bg-surface px-3 py-3 text-left text-xs font-medium text-muted">{formatDate(data.date).split(", ")[1]}</th>
              {data.resources.map((r) => (
                <th key={r.resource.id} className="px-2 py-3 text-left">
                  <span className="block font-semibold">{r.resource.name}</span>
                  <span className="block text-xs font-normal text-muted">
                    {r.resource.sport.replace("-", " ")} · {r.resource.slotLengthMins}m
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {allStarts.map((start) => (
              <tr key={start} className="border-t border-line">
                <td className="sticky left-0 z-10 bg-surface px-3 py-1 text-xs font-medium tabular-nums text-muted">{formatMins(start, { compact: true })}</td>
                {data.resources.map((r) => {
                  const s = r.slots.find((x) => x.startMins === start);
                  if (!s) return <td key={r.resource.id} className="px-1 py-1" />;
                  const booked = s.booking || s.status === "booked" || s.status === "held";
                  const blocked = !!s.block;
                  return (
                    <td key={r.resource.id} className="px-1 py-1">
                      <button
                        type="button"
                        disabled={booked && !s.booking}
                        onClick={() => {
                          if (blocked)
                            return remove.mutate(s.block!.id, { onSuccess: () => toast.success("Slot unblocked"), onError: (e) => toast.error(e.message) });
                          if (booked) {
                            if (s.booking?.id) return setBookingId(s.booking.id);
                            return toast(`${s.booking?.customer ?? "Booked"} · ${s.booking?.code ?? "other channel"}`);
                          }
                          if (s.isPast) return toast("That slot is in the past");
                          setSel({ resourceId: r.resource.id, resourceName: r.resource.name, slot: s, hours: 1 });
                        }}
                        className={cn(
                          "flex h-11 w-full min-w-24 items-center justify-between gap-1 rounded-lg px-2 text-left text-xs transition-colors",
                          blocked
                            ? "bg-[repeating-linear-gradient(45deg,var(--color-field),var(--color-field)_4px,var(--color-line-strong)_4px,var(--color-line-strong)_8px)] text-muted"
                            : booked
                              ? s.booking?.status === "checked_in"
                                ? "bg-free-tint text-free"
                                : "bg-tint text-brand-ink"
                              : s.isPast
                                ? "bg-field/60 text-subtle"
                                : "border border-line-strong hover:border-brand",
                        )}
                      >
                        <span className="truncate font-semibold">{blocked ? s.block!.reason : booked ? (s.booking?.customer ?? "Booked") : s.isPast ? "Past" : "Free"}</span>
                        <span className="flex shrink-0 items-center gap-0.5 text-muted">
                          {s.booking?.source === "host" && <span className="rounded bg-surface/70 px-1 text-[11px] font-semibold">DESK</span>}
                          {s.booking && (s.booking.amountDue ?? 0) > 0 && <span className="rounded bg-warn-tint px-1 text-[11px] font-semibold text-warn">DUE</span>}
                          {s.peak && !booked && !blocked && !s.isPast && <Zap className="size-3" />}
                          {money && !booked && !blocked && !s.isPast && s.price !== null && formatINR(s.price)}
                          {blocked && <Ban className="size-3" />}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!money && (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <Lock className="size-3.5" /> Your role doesn&apos;t show slot prices.
        </p>
      )}

      <Sheet
        open={!!sel}
        onOpenChange={(o) => !o && setSel(null)}
        title={`${sel?.resourceName ?? ""} · ${sel ? formatMins(sel.slot.startMins, { compact: true }) : ""}`}
        description={sel ? `${formatDate(data.date)}. Book it for a guest, or block it.` : undefined}
        footer={
          <Button
            size="lg"
            block
            variant={canRecord ? "secondary" : "primary"}
            loading={add.isPending}
            onClick={() =>
              sel &&
              add.mutate(
                { resourceId: sel.resourceId, date: data.date, startMins: sel.slot.startMins, endMins: sel.slot.startMins + sel.hours * (sel.slot.endMins - sel.slot.startMins), reason },
                {
                  onSuccess: () => {
                    toast.success("Blocked. Players can't book it now.");
                    setSel(null);
                  },
                  onError: (e) => toast.error(e.message),
                },
              )
            }
          >
            Block slot{sel && sel.hours > 1 ? "s" : ""}
          </Button>
        }
      >
        {sel && (
          <div className="flex flex-col gap-5 pb-2">
            {canRecord && (
              <Button
                size="lg"
                block
                onClick={() => {
                  const preset = { venueId: data.venueId, resourceId: sel.resourceId, date: data.date, startMins: sel.slot.startMins };
                  setSel(null);
                  openRecord(preset);
                }}
              >
                <Plus className="size-4" /> Book for a guest
              </Button>
            )}
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">Block reason</span>
              <div className="flex flex-wrap gap-2">
                {REASONS.map((r) => (
                  <button key={r} type="button" onClick={() => setReason(r)} className={cn("h-10 rounded-full border px-4 text-sm font-semibold", reason === r ? "border-brand bg-brand text-on-brand" : "border-line-strong")}>
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">How many slots?</span>
              <div className="flex gap-2">
                {[1, 2, 3, 4].map((h) => (
                  <button key={h} type="button" onClick={() => setSel({ ...sel, hours: h })} className={cn("h-11 flex-1 rounded-xl border text-sm font-semibold", sel.hours === h ? "border-brand bg-tint text-brand-ink" : "border-line-strong")}>
                    {h}
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted">
                {formatMins(sel.slot.startMins)} – {formatMins(sel.slot.startMins + sel.hours * (sel.slot.endMins - sel.slot.startMins))}
              </p>
            </div>
          </div>
        )}
      </Sheet>
      <RecordBookingSheet open={recordOpen} onOpenChange={setRecordOpen} preset={record} settings={settings} access={access} />
      <BulkSheet open={bulk} onOpenChange={setBulk} schedule={data} settings={settings} access={access} />
      <BookingActionsSheet id={bookingId} onClose={() => setBookingId(null)} />
    </div>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-3.5 rounded", cls)} /> {label}
    </span>
  );
}
