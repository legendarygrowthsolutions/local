"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft, CircleX, Lock, ShieldCheck } from "lucide-react";
import type { BookingView } from "@/services/bookings";
import { useBooking } from "@/lib/api/hooks";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/pricing";
import { useCountdown } from "./hold-timer";
import { PayAtVenueOption } from "./pay-at-venue";
import { useRazorpayCheckout, withHold } from "./use-razorpay";

export function RazorpayCheckout({ initial, scriptSrc }: { initial: BookingView; scriptSrc: string }) {
  const router = useRouter();
  const { data: booking = initial } = useBooking(initial.id, initial);
  const { start, opening, error, hold } = useRazorpayCheckout(scriptSrc);
  const left = useCountdown(withHold(booking, hold).holdExpiresAt);
  const expired = left === 0 || booking.status === "expired";
  const total = formatINR(booking.price.total);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 px-5 pb-7 pt-4">
      <div className="flex h-11 items-center gap-1.5">
        <button type="button" onClick={() => router.back()} className="-ml-2.5 grid size-11 flex-none place-items-center" aria-label="Back">
          <ChevronLeft className="size-[24px]" strokeWidth={1.8} />
        </button>
        <h1 className="flex-1 font-display text-2xl font-medium">Payment</h1>
      </div>

      <section className="flex flex-col items-start gap-1 rounded-3xl bg-feature p-5 text-white" aria-label="Amount payable">
        <span className="text-[13px] text-feature-muted">Amount payable</span>
        <span className="text-4xl font-semibold">{total}</span>
        <span className="flex w-full justify-between gap-3 text-xs text-feature-muted">
          <span>Order #{booking.code}</span>
          {left !== null && left > 0 && (
            <span className="tabular-nums" suppressHydrationWarning>
              Held {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
            </span>
          )}
        </span>
      </section>

      {error && (
        <div className="flex gap-3 rounded-2xl border border-danger-line bg-danger-tint p-4" role="alert">
          <CircleX className="size-5 shrink-0 text-danger" aria-hidden />
          <p className="text-sm text-ink-2">{error}</p>
        </div>
      )}

      <p className="flex items-start gap-2 rounded-2xl bg-field p-4 text-sm text-ink-2">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
        {booking.soldBy ? (
          <span>
            Tickets for this event are sold by <b className="text-ink">{booking.soldBy}</b>. You pay {booking.soldBy} directly, securely through Razorpay, with UPI, cards, netbanking or wallets; tonite handles your booking. Your card details never reach tonite.
          </span>
        ) : (
          "Pay securely with UPI, cards, netbanking or wallets through Razorpay. Your card details never reach tonite."
        )}
      </p>

      <div className="mt-auto flex flex-col gap-2.5 pt-2">
        {expired ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-field p-4">
            <p className="text-sm">Your hold expired and the spots were released.</p>
            <Button variant="secondary" onClick={() => router.push(booking.href ?? "/")}>
              Start again
            </Button>
          </div>
        ) : (
          <>
            <Button size="lg" block className="font-semibold" loading={opening} disabled={opening} onClick={() => start(initial.id)}>
              <Lock className="size-4" aria-hidden /> Pay {total}
            </Button>
            <PayAtVenueOption booking={booking} disabled={opening} />
          </>
        )}
      </div>
    </main>
  );
}
