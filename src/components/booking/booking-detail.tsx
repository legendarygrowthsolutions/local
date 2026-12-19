"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { BookingView, FestivalBookingDay, FestivalUse } from "@/services/bookings";
import { useBooking, useCancelBooking } from "@/lib/api/hooks";
import { BackBar } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { TicketActions, TicketCard } from "@/features/booking/ticket";
import { PriceBreakdown } from "@/features/booking/price-breakdown";
import { PAY_AT_VENUE_TERMS } from "@/features/booking/pay-at-venue";
import { RescheduleSheet } from "./reschedule-sheet";
import { dayTitle, linesText } from "@/features/booking/festival-format";
import { formatINR } from "@/lib/pricing";
import { formatWhen, todayIST } from "@/lib/time";
import { cn } from "@/lib/utils";

export function BookingDetail({ initial }: { initial: BookingView }) {
  const { data = initial } = useBooking(initial.id, initial);
  const b = data;
  const cancel = useCancelBooking(initial.id);
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const active = b.status === "confirmed" || b.status === "requested";
  return (
    <>
      <BackBar title="Booking" fallback="/me/bookings" className="md:hidden" />
      <main className="mx-auto flex max-w-lg flex-col gap-5 px-4 pt-5 md:pt-10 lg:mx-0 lg:grid lg:max-w-none lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:px-0 lg:pt-0">
        <Link href="/me/bookings" className="hidden items-center gap-1 text-sm font-semibold text-muted hover:text-ink md:inline-flex lg:col-span-2">
          <ChevronLeft className="size-4" /> Bookings
        </Link>
        <div className="flex flex-col gap-5">
          <TicketCard booking={b} />
          {active && <TicketActions booking={b} />}
          {b.href && (
            <Button asChild variant="secondary" block>
              <Link href={b.href}>View {b.kind === "venue" ? "venue" : "event"} page</Link>
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-5 lg:sticky lg:top-24">
          {b.festival && <FestivalDays days={b.festival.days} live={b.status === "confirmed" || b.status === "checked_in"} />}
          <section className="rounded-3xl border border-line bg-surface p-5">
            <h2 className="mb-4 text-lg font-semibold">Payment</h2>
            <PriceBreakdown price={b.price} coupon={b.couponCode} />
            {b.paymentRef && <p className="mt-3 text-xs text-subtle">Ref {b.paymentRef}</p>}
            {b.soldBy && <p className="mt-1 text-xs text-subtle">Sold by {b.soldBy}, paid to {b.soldBy} through Razorpay. Refunds are made from their account.</p>}
            {b.dueAtVenue ? (
              (b.amountDue ?? 0) > 0 && active ? (
                <div className="mt-3 flex flex-col gap-2">
                  <p className="rounded-xl bg-urgent-tint px-3 py-2.5 text-sm font-semibold text-urgent">Pay {formatINR(b.amountDue!)} in cash at the venue. Entry only after payment.</p>
                  <p className="text-xs text-muted">{PAY_AT_VENUE_TERMS[2]} {PAY_AT_VENUE_TERMS[3]}</p>
                </div>
              ) : b.status === "no_show" ? (
                <p className="mt-3 rounded-xl bg-danger-tint px-3 py-2 text-sm font-semibold text-danger">The host marked this booking as a no-show. Nothing was paid.</p>
              ) : (b.amountDue ?? 0) === 0 && (b.status === "confirmed" || b.status === "checked_in") ? (
                <p className="mt-3 rounded-xl bg-free-tint px-3 py-2 text-sm font-semibold text-free">Paid at the venue</p>
              ) : null
            ) : (
              (b.amountDue ?? 0) > 0 && <p className="mt-3 rounded-xl bg-warn-tint px-3 py-2 text-sm font-semibold text-warn">{formatINR(b.amountDue!)} to pay at the venue</p>
            )}
          </section>
          {active && (b.reschedule.allowed || (b.rescheduledCount ?? 0) > 0) && (
            <section className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
              <h2 className="text-lg font-semibold">Change the time</h2>
              {b.rescheduledFrom && <p className="text-sm text-muted">Moved from {formatWhen(b.rescheduledFrom)}.</p>}
              <p className="text-sm text-muted">{b.reschedule.reason}</p>
              {b.reschedule.allowed && (
                <Button variant="secondary" onClick={() => setMoving(true)}>
                  Move booking
                </Button>
              )}
            </section>
          )}
          {active && (
            <section className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5">
              <h2 className="text-lg font-semibold">Cancellation</h2>
              <p className="text-sm text-muted">{b.cancel.reason}</p>
              {b.cancel.allowed && (
                <Button variant="danger" onClick={() => setOpen(true)}>
                  Cancel booking
                </Button>
              )}
            </section>
          )}
        </div>
      </main>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Cancel this booking?"
        description={b.cancel.refundAmount > 0 ? `You'll get ${formatINR(b.cancel.refundAmount)} back to your original payment method in 5–7 days.` : "Your spot will be released for someone else."}
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" size="lg" block onClick={() => setOpen(false)}>
              Keep it
            </Button>
            <Button
              size="lg"
              block
              className="bg-danger text-surface hover:bg-danger/90"
              loading={cancel.isPending}
              onClick={() =>
                cancel.mutate(undefined, {
                  onSuccess: (r) => {
                    setOpen(false);
                    toast.success(r.refundAmount > 0 ? `Cancelled · ${formatINR(r.refundAmount)} refund on its way` : "Booking cancelled");
                  },
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              Yes, cancel
            </Button>
          </div>
        }
      >
        <p className="pb-2 text-sm text-muted">{b.cancel.reason}</p>
      </Sheet>
      <RescheduleSheet booking={b} open={moving} onOpenChange={setMoving} />
    </>
  );
}

/** What became of one thing the booking includes, in the guest's words. */
function statusOf(u: FestivalUse, over: boolean): { text: string; tone: "done" | "card" | "open" | "missed" } {
  if (u.kind === "entry") {
    if (u.used >= u.qty) return { text: u.qty > 1 ? `All ${u.qty} entered` : "Entered", tone: "done" };
    if (u.used > 0) return { text: `${u.used} of ${u.qty} entered`, tone: "done" };
    return over ? { text: "Not used", tone: "missed" } : { text: "Not used yet", tone: "open" };
  }
  const parts = [u.used > 0 ? `${u.used} used` : null, u.onCard > 0 ? `${u.onCard} on your card` : null, u.left > 0 && (u.used > 0 || u.onCard > 0) ? `${u.left} unused` : null].filter(Boolean);
  if (parts.length) return { text: parts.join(" · "), tone: u.left === 0 && u.onCard === 0 ? "done" : u.onCard > 0 ? "card" : "open" };
  return over ? { text: "Not used", tone: "missed" } : { text: "Not used yet", tone: "open" };
}

const TONE = { done: "bg-field text-muted", card: "bg-tint text-brand-ink", open: "bg-free-tint text-free", missed: "bg-field text-subtle" } as const;

/**
 * Multi-day events: the booking day by day. For a live booking each line shows where it stands
 * (entered or not, add-ons used / moved onto a tap card / unused), read from its entitlements;
 * otherwise just what was bought for each day.
 */
function FestivalDays({ days, live }: { days: FestivalBookingDay[]; live: boolean }) {
  const today = todayIST();
  return (
    <section className="rounded-3xl border border-line bg-surface p-5" aria-labelledby="bk-days">
      <h2 id="bk-days" className="text-lg font-semibold">
        Your days
      </h2>
      <p className="mt-1 text-sm text-muted">One QR code for all of it. Show it at the gate each day and at the help desk for add-ons.</p>
      <ul className="mt-4 flex flex-col divide-y divide-line">
        {days.map((d) => {
          const uses = live && d.uses?.length ? d.uses : null;
          const isToday = d.ymd === today && !d.over;
          return (
            <li key={d.sessionId ?? "all"} className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0">
              <p className="flex flex-wrap items-center gap-2">
                <span className={cn("font-semibold", d.over && "text-muted")}>{d.sessionId ? dayTitle(d) : uses ? "Use on any day" : dayTitle(d)}</span>
                {isToday && <span className="rounded-md bg-brand px-1.5 py-0.5 text-[11px] font-semibold text-on-brand">Today</span>}
                {d.over && <span className="rounded-md bg-field px-1.5 py-0.5 text-[11px] font-medium text-muted">OVER</span>}
              </p>
              {!d.sessionId && d.lines.length > 0 && <p className="text-sm text-ink-2">{linesText(d.lines)}</p>}
              {uses ? (
                <ul className="flex flex-col gap-1.5">
                  {uses.map((u, i) => {
                    const st = statusOf(u, d.over);
                    return (
                      <li key={i} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0">
                          {u.label} × {u.qty}
                          {u.fromPass && <span className="text-muted"> · with pass</span>}
                        </span>
                        <span className={cn("flex-none rounded-full px-2.5 py-1 text-xs font-semibold", TONE[st.tone])}>{st.text}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                d.sessionId && d.lines.length > 0 && <p className="text-sm text-ink-2">{linesText(d.lines)}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
