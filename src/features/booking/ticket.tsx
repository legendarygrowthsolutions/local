"use client";

import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Banknote, CalendarPlus, Download, MapPin, Share2, WalletCards } from "lucide-react";
import { toast } from "sonner";
import type { BookingView } from "@/services/bookings";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatMins, formatRange, fromISO } from "@/lib/time";
import { cn, SITE_NAME } from "@/lib/utils";
import { venueTba } from "@/lib/source-terms";
import { dayTitle, linesText } from "./festival-format";
import { entryHowTo, useFestivalGuestInfo } from "./festival-info";

const STATUS: Record<string, { label: string; cls: string }> = {
  confirmed: { label: "Confirmed", cls: "bg-free-tint text-free" },
  requested: { label: "Awaiting host approval", cls: "bg-warn-tint text-warn" },
  checked_in: { label: "Checked in", cls: "bg-field text-muted" },
  cancelled: { label: "Cancelled", cls: "bg-field text-muted" },
  refunded: { label: "Refunded", cls: "bg-field text-muted" },
  no_show: { label: "No-show", cls: "bg-danger-tint text-danger" },
};

function icsFor(b: BookingView) {
  const fmt = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${SITE_NAME}//booking//EN`,
    "BEGIN:VEVENT",
    `UID:${b.id}@local`,
    `DTSTAMP:${fmt(new Date().toISOString())}`,
    `DTSTART:${fmt(b.startsAt)}`,
    `DTEND:${fmt(b.endsAt)}`,
    `SUMMARY:${b.title}`,
    `LOCATION:${b.venueName}`,
    `DESCRIPTION:Booking ${b.code}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

/** Wireframe 14 ticket: dark title band, key facts, perforation, QR with booking ID. */
export function TicketCard({ booking, className }: { booking: BookingView; className?: string }) {
  const s = STATUS[booking.status] ?? STATUS.confirmed;
  const inactive = booking.status === "cancelled" || booking.status === "refunded" || booking.status === "no_show";
  const unpaidAtVenue = booking.dueAtVenue && (booking.amountDue ?? 0) > 0 && !inactive;
  const endYmd = fromISO(booking.endsAt).ymd;
  const multiDay = endYmd !== booking.dateYmd;
  const venue = booking.kind === "venue";
  // Multi-day events: the days this one QR is good for, with what was bought for each.
  const fest = booking.festival;
  const festDays = fest?.days.filter((d) => d.lines.length > 0) ?? [];
  // How this event lets people in (QR at the gate, or a tap card from the Box Office) and its balance page.
  const festInfo = useFestivalGuestInfo(fest ? booking.listingId : null);
  const onCard = festInfo?.entryMode === "card" || festInfo?.entryMode === "both";
  const passName = fest?.days.find((d) => d.sessionId === null)?.lines[0]?.name ?? "Season pass";
  return (
    <article className={cn("overflow-hidden rounded-3xl border border-line bg-white text-plum", className)} aria-label={`Ticket for ${booking.title}`}>
      <div className="flex items-start justify-between gap-3 bg-feature px-[20px] py-4 text-white">
        <h2 className="min-w-0 text-[20px] font-semibold leading-[1.15]">{booking.title}</h2>
        {booking.status !== "confirmed" && <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", s.cls)}>{s.label}</span>}
      </div>
      {fest ? (
        <dl className="grid grid-cols-2 gap-3 px-[20px] py-4">
          <Kv label={fest.dayCount > 1 ? "Dates" : "Date"} value={fest.dateLabel} />
          <Kv label="Gates open" value={formatMins(fromISO(fest.days.find((d) => d.startsAt)?.startsAt ?? booking.startsAt).mins)} />
          <div className="col-span-2 flex min-w-0 flex-col gap-1.5">
            <dt className="text-[11px] font-semibold text-plum/70">{fest.pass ? `${passName} · all ${fest.dayCount} days` : fest.dayCount > 1 ? `Your ${fest.dayCount} days` : "Your day"}</dt>
            <dd>
              <ul className="flex flex-col gap-1.5">
                {festDays.map((d) => (
                  <li key={d.sessionId ?? "all"} className="flex flex-col text-sm">
                    <span className="font-semibold">{dayTitle(d)}</span>
                    <span className="text-[13px] text-plum/80">{linesText(d.lines)}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
          <Kv label="Venue" value={booking.venueName} />
          <Kv label="One QR" value="For every day and add-on" />
          {onCard && !inactive && <p className="col-span-2 rounded-xl bg-plum/5 px-3 py-2 text-[13px] font-semibold">{entryHowTo(festInfo?.entryMode)}</p>}
        </dl>
      ) : (
        <dl className="grid grid-cols-2 gap-3 px-[20px] py-4">
          <Kv label="Date" value={multiDay ? `${formatDate(booking.dateYmd).split(", ")[1]} – ${formatDate(endYmd).split(", ")[1]}` : formatDate(booking.dateYmd)} />
          <Kv label={venue ? "Time" : "Entry"} value={venue ? formatRange(booking.startsAt, booking.endsAt) : formatMins(fromISO(booking.startsAt).mins)} />
          <Kv label={venue ? "Court" : "Tickets"} value={booking.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.label}`).join(", ")} />
          <Kv label="Venue" value={venueTba(booking.venueName) ? "To be announced" : booking.venueName} />
          {booking.attendee?.name && <Kv label="Name" value={booking.attendee.name} />}
          {booking.price.total > 0 && <Kv label="Paid" value={formatINR(booking.price.total)} />}
        </dl>
      )}
      {unpaidAtVenue && (
        <p className="mx-[20px] mb-3 flex items-start gap-2 rounded-xl bg-tangerine/15 px-3 py-2.5 text-[13px] font-semibold text-plum">
          <Banknote className="mt-px size-4 shrink-0" aria-hidden />
          <span>
            Pay {formatINR(booking.amountDue!)} in cash at the venue. Entry only after payment.
          </span>
        </p>
      )}
      {booking.dueAtVenue && !unpaidAtVenue && !inactive && <p className="mx-[20px] mb-3 rounded-xl bg-plum/5 px-3 py-2 text-[13px] font-semibold text-plum">Paid at the venue</p>}
      <div className="flex h-5 items-center" aria-hidden>
        <span className="-ml-[12px] size-[24px] flex-none rounded-full border border-line bg-ground" />
        <span className="flex-1 border-t-2 border-dashed border-plum/20" />
        <span className="-mr-[12px] size-[24px] flex-none rounded-full border border-line bg-ground" />
      </div>
      <div className="flex flex-col items-center gap-2 px-[20px] pb-[20px] pt-3.5">
        <div className={cn("rounded-xl border border-plum/10 bg-white p-2.5", inactive && "opacity-30")}>
          <QRCodeSVG value={`LOCAL:${booking.code}`} size={116} fgColor="#470937" bgColor="#FFFFFF" level="M" aria-label={`QR code for booking ${booking.code}`} />
        </div>
        <span className="text-xs font-semibold text-plum/70">Booking ID · {booking.code}</span>
        {booking.soldBy && <span className="text-xs text-plum/70">Sold by {booking.soldBy} · booked on tonite</span>}
        {festInfo?.href && festInfo.enabled && !inactive && (
          <Link href={festInfo.href} className="mt-1 flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-plum underline-offset-2 hover:underline print:hidden">
            <WalletCards className="size-4" aria-hidden />
            Check your card balance
          </Link>
        )}
      </div>
    </article>
  );
}

function Kv({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[11px] font-semibold text-plum/70">{label}</dt>
      <dd className="text-sm font-semibold">{value}</dd>
    </div>
  );
}

export function TicketActions({ booking, mapsQuery }: { booking: BookingView; mapsQuery?: string }) {
  const download = () => {
    const blob = new Blob([icsFor(booking)], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${booking.code}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const share = async () => {
    const text = `I'm going to ${booking.title} on ${booking.festival?.dateLabel ?? formatDate(booking.dateYmd)}!`;
    const url = booking.href ? new URL(booking.href, window.location.origin).toString() : window.location.origin;
    if (navigator.share) {
      try {
        await navigator.share({ title: booking.title, text, url });
      } catch {}
    } else {
      await navigator.clipboard?.writeText(`${text} ${url}`);
      toast.success("Copied to clipboard");
    }
  };
  const q = encodeURIComponent(mapsQuery ?? booking.venueName);
  const act = "flex flex-1 flex-col items-center gap-1.5 py-1.5 text-xs font-semibold";
  const icon = "grid size-[52px] place-items-center rounded-full border border-line bg-surface text-brand transition-colors hover:border-line-strong";
  return (
    <div className="flex gap-2 print:hidden">
      <button type="button" onClick={download} className={act}>
        <span className={icon}>
          <CalendarPlus className="size-5" aria-hidden />
        </span>
        Calendar
      </button>
      {!venueTba(booking.venueName) && (
        <a href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noopener noreferrer" className={act}>
          <span className={icon}>
            <MapPin className="size-5" aria-hidden />
          </span>
          Directions
        </a>
      )}
      <button type="button" onClick={share} className={act}>
        <span className={icon}>
          <Share2 className="size-5" aria-hidden />
        </span>
        Share
      </button>
      <button type="button" onClick={() => window.print()} className={act}>
        <span className={icon}>
          <Download className="size-5" aria-hidden />
        </span>
        Save PDF
      </button>
    </div>
  );
}
