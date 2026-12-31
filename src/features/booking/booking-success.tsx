"use client";

import { m } from "motion/react";
import Link from "next/link";
import { useEffect } from "react";
import type { BookingView } from "@/services/bookings";
import { useDraftStore } from "@/stores/booking-draft";
import { formatINR } from "@/lib/pricing";
import { JoinClubCard } from "@/components/club/join-club";
import { TicketActions, TicketCard } from "./ticket";
import { venueTba } from "@/lib/source-terms";

function Check() {
  return (
    <m.svg viewBox="0 0 64 64" className="size-[68px] rounded-full shadow-[0_0_0_8px_var(--color-tint)]" initial="hidden" animate="show" aria-hidden>
      <m.circle cx="32" cy="32" r="32" fill="var(--color-brand)" variants={{ hidden: { scale: 0 }, show: { scale: 1, transition: { type: "spring", stiffness: 260, damping: 18 } } }} />
      <m.path
        d="M20 33 l8 8 l16 -18"
        fill="none"
        stroke="var(--color-on-brand)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        variants={{ hidden: { pathLength: 0 }, show: { pathLength: 1, transition: { delay: 0.25, duration: 0.4, ease: "easeOut" } } }}
      />
    </m.svg>
  );
}

/** `clubMember`: already in tonite membership, so the join card is not shown. */
/** `sentBy`: what really goes out for this booking (the page works it out from the configured providers). */
export function BookingSuccess({ booking, clubMember = true, sentBy = { email: false, text: false, whatsapp: false } }: { booking: BookingView; clubMember?: boolean; sentBy?: { email: boolean; text: boolean; whatsapp: boolean } }) {
  // The draft for this listing is done with.
  useEffect(() => {
    const key = booking.listingId ? `e:${booking.listingId}` : `v:${booking.venueId}`;
    useDraftStore.getState().clear(key);
  }, [booking.listingId, booking.venueId]);

  const requested = booking.status === "requested";
  const what = booking.kind === "venue" ? "booking" : "ticket";
  const tba = venueTba(booking.venueName);
  const sent = [sentBy.email && booking.attendee?.email ? `emailed your ${what} to ${booking.attendee.email}` : null, sentBy.whatsapp ? "sent it on WhatsApp" : sentBy.text ? "texted you the details" : null].filter(Boolean).join(" and ");
  const lead = tba ? `Your spot is reserved. The venue isn't announced yet; we'll update your ${what} when it is.` : `Your spot is reserved. Your ${what} is below with the venue and entry time.`;
  const after = sent ? ` We've ${sent}. It's also saved in My bookings.` : ` It's saved in My bookings, so you can open it anytime.`;
  const atVenue = booking.dueAtVenue && (booking.amountDue ?? 0) > 0;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-[20px] px-5 pb-7 pt-7">
      <div className="flex flex-col items-center gap-2 text-center">
        <Check />
        <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.35 } }}>
          <h1 className="font-display text-[30px] font-medium leading-tight">{requested ? "Request sent." : "You\u2019re booked."}</h1>
          <p className="mt-1 text-sm text-muted">
            {requested
              ? "The host will confirm shortly. You'll see their answer in My bookings and your inbox."
              : lead + after}
          </p>
          {atVenue && (
            <p className="mt-2 text-sm font-semibold text-urgent">
              Bring {formatINR(booking.amountDue!)} in cash. You&apos;ll be let in once you&apos;ve paid the host.
            </p>
          )}
        </m.div>
      </div>
      <m.div initial={{ opacity: 0, y: 40, rotate: -1.5 }} animate={{ opacity: 1, y: 0, rotate: 0, transition: { delay: 0.5, type: "spring", stiffness: 200, damping: 22 } }}>
        <TicketCard booking={booking} />
      </m.div>
      <m.div initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.8 } }} className="flex flex-1 flex-col gap-[20px]">
        <TicketActions booking={booking} />
        {!clubMember && <JoinClubCard bookingId={booking.id} />}
        <Link href="/me/bookings" className="mt-auto flex h-14 items-center justify-center rounded-2xl border-[1.5px] border-ink text-base font-semibold transition-colors hover:bg-ink hover:text-surface print:hidden">
          View my bookings
        </Link>
      </m.div>
    </main>
  );
}
