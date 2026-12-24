"use client";

import { Select } from "@/components/ui/select";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, m } from "motion/react";
import { ShieldCheck, Tag, X } from "lucide-react";
import { entryOnCard, type Booking, type EntryMode, type FormField, type HoldRequest, type ListingCard } from "@/contracts";
import type { Draft } from "@/stores/booking-draft";
import { useApplyCoupon, useHold } from "@/lib/api/hooks";
import { Button } from "@/components/ui/button";
import { Cover } from "@/components/ui/cover";
import { Skeleton } from "@/components/ui/skeleton";
import { formatINR } from "@/lib/pricing";
import { formatDate, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useCountdown } from "./hold-timer";
import { withHold, type HoldEnd } from "./use-razorpay";
import { PriceBreakdown } from "./price-breakdown";
import { daysLabel, dayTitle, groupByDay, type DaySession } from "./festival-format";
import { urlId } from "@/lib/url-id";

type Attendee = NonNullable<Draft["attendee"]>;

export function reviewDetailsErrors(fields: FormField[], a: Attendee) {
  const errs: Record<string, string> = {};
  if (!a.name || a.name.trim().length < 2) errs.name = "Enter a name";
  if (!/^[6-9]\d{9}$/.test(a.phone)) errs.phone = "Enter a valid number";
  if (a.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)) errs.email = "Enter a valid email";
  for (const f of fields) if (f.required && !a.answers?.[f.id]) errs[f.id] = `${f.label} is required`;
  return errs;
}

/**
 * Wireframe 12. Creates (or reuses) the hold, then shows the order, the editable "Your details" card,
 * a coupon field and the price breakdown. Free orders come back confirmed and skip straight to the ticket.
 */
export function Review({
  request,
  card,
  onHeld,
  onBack,
  policy,
  onState,
  holdEnd,
  details,
  festivalDays,
  entryMode,
}: {
  request: HoldRequest;
  card: ListingCard;
  onHeld: (b: Booking) => void;
  onBack: () => void;
  policy: string;
  onState: (b: Booking | null, busy: boolean) => void;
  /** The hold's new end once the payment has been opened from here. */
  holdEnd?: HoldEnd | null;
  /** When set, name/phone/email and optional host questions are edited here. */
  details?: DetailsProps;
  /** Set for a multi-day event (its days): the order is shown grouped by day with a date range. */
  festivalDays?: DaySession[];
  /** Multi-day events: how people get in (QR at the gate, or a tap card collected at the Box Office). */
  entryMode?: EntryMode;
}) {
  const hold = useHold();
  const router = useRouter();
  const [heldBooking, setBooking] = useState<Booking | null>(null);
  const booking = useMemo(() => heldBooking && withHold(heldBooking, holdEnd), [heldBooking, holdEnd]);
  const started = useRef(false);
  const coupon = useApplyCoupon(booking?.id ?? "");
  const [code, setCode] = useState("");
  const left = useCountdown(booking?.holdExpiresAt);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    hold.mutate(request, {
      onSuccess: (b) => {
        if (b.status === "confirmed" || b.status === "requested") return router.replace(`/book/done/${urlId(b.id)}`);
        setBooking(b);
        onHeld(b);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onState(left === 0 ? null : booking, hold.isPending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking, hold.isPending, left === 0]);

  if (hold.error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface p-5">
        <p className="font-display text-xl font-medium">That didn&apos;t go through</p>
        <p className="text-muted">{hold.error.message}</p>
        <Button variant="secondary" onClick={onBack}>
          Change selection
        </Button>
      </div>
    );
  }
  if (!booking) {
    return (
      <div className="flex flex-col gap-3.5" aria-busy>
        <Skeleton className="h-[88px] rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-12 rounded-xl" />
        <Skeleton className="h-36 rounded-2xl" />
      </div>
    );
  }

  // Multi-day events: lines by day, and the days covered (every day of the event when there's a pass).
  const groups = festivalDays ? groupByDay(booking.items.filter((i) => i.ticketTypeId), festivalDays) : null;
  const dayGroups = groups?.filter((g) => g.ymd) ?? [];
  const hasPass = !!groups?.some((g) => g.sessionId === null);
  const festivalWhen = groups ? daysLabel(hasPass ? festivalDays!.map((x) => fromISO(x.startsAt).ymd) : dayGroups.map((g) => g.ymd!)) : null;
  const qtyLine = groups
    ? [hasPass ? groups.find((g) => g.sessionId === null)!.lines.map((l) => l.name).join(", ") : null, dayGroups.length ? `${dayGroups.length} ${dayGroups.length === 1 ? "day" : "days"}` : null].filter(Boolean).join(" + ")
    : booking.items.map((it) => `${it.qty > 1 ? `${it.qty} × ` : ""}${it.label}`).join(", ");
  const itemsLabel = groups
    ? "Tickets and add-ons"
    : booking.items.length === 1 && booking.items[0].qty > 1
      ? `${booking.kind === "venue" ? "Slot" : "Tickets"} (${booking.items[0].qty} × ${formatINR(booking.items[0].unitPrice)})`
      : booking.kind === "venue"
        ? "Court booking"
        : booking.items.length === 1 && booking.items[0].qty === 1
          ? booking.items[0].label
          : "Tickets";

  return (
    <div className="flex flex-col gap-3.5">
      {left === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-2xl bg-urgent-tint p-4 text-urgent">
          <p className="text-sm font-semibold">Your hold ran out and the spots were released.</p>
          <Button size="sm" variant="secondary" onClick={onBack}>
            Pick again
          </Button>
        </div>
      )}

      <section className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3.5">
        <Cover media={card.media} tone={card.tone} icon={card.icon} alt="" sizes="58px" className="size-[60px] flex-none rounded-xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-[15px] font-semibold leading-snug">{booking.title}</h2>
          <p className="truncate text-[13px] text-muted">
            {festivalWhen || formatDate(fromISO(booking.startsAt).ymd)} · {booking.venueName}
          </p>
          <p className="truncate text-[13px] font-semibold">{qtyLine}</p>
        </div>
        <button type="button" onClick={onBack} className="flex-none text-[13px] font-semibold text-brand">
          Edit
        </button>
      </section>

      {groups && (
        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3.5" aria-labelledby="rv-order">
          <h2 id="rv-order" className="text-[18px] font-semibold">
            Your order
          </h2>
          {groups.map((g) => (
            <div key={g.sessionId ?? "all"} className="flex flex-col gap-1 text-sm">
              <p className="text-[11px] font-medium text-muted">{dayTitle(g)}</p>
              <ul className="flex flex-col gap-1">
                {g.lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0">
                      {l.name} × {l.qty}
                    </span>
                    <span className="flex-none tabular-nums">{formatINR(l.amount, { free: "Free" })}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-[13px] text-muted">
            {entryOnCard(entryMode ?? "qr")
              ? "One QR code covers everything here. Show it at the Box Office to collect your tap card with your entry and credits on it."
              : "One QR code covers everything here. Show it at the gate on each day."}
          </p>
        </section>
      )}

      {details ? (
        <DetailsCard details={details} />
      ) : (
        booking.attendee && (
          <p className="rounded-2xl border border-line bg-surface p-3.5 text-sm text-muted">
            For <b className="text-ink">{booking.attendee.name}</b> · +91 {booking.attendee.phone}
          </p>
        )
      )}

      <section className="flex flex-col gap-2">
        {booking.price.discountRule && (
          <div className="flex items-center gap-3 rounded-xl border border-free/30 bg-free-tint px-3.5 py-3">
            <Tag className="size-5 text-free" aria-hidden />
            <p className="flex-1 text-sm">
              <b>{booking.price.discountRule.name}</b> applied automatically · you save {formatINR(booking.price.discount)}
              <span className="block text-xs text-muted">A coupon can replace it only if it takes more off.</span>
            </p>
          </div>
        )}
        {booking.couponCode ? (
          <div className="flex items-center gap-3 rounded-xl border border-free/30 bg-free-tint px-3.5 py-3">
            <Tag className="size-5 text-free" aria-hidden />
            <p className="flex-1 text-sm">
              <b>{booking.couponCode}</b> applied · you save {formatINR(booking.price.discount)}
            </p>
            <button type="button" aria-label="Remove coupon" onClick={() => coupon.mutate(null, { onSuccess: setBooking })} className="grid size-8 place-items-center rounded-full hover:bg-surface/60">
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim()) coupon.mutate(code.trim(), { onSuccess: (b) => (setBooking(b), setCode("")) });
            }}
          >
            <label className="flex-1">
              <span className="sr-only">Coupon code</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Coupon code"
                className={cn(FIELD, "border-line-strong uppercase placeholder:normal-case")}
              />
            </label>
            <button type="submit" disabled={coupon.isPending} className="h-[48px] flex-none rounded-xl border-[1.5px] border-ink bg-surface px-[20px] font-semibold disabled:opacity-60">
              Apply
            </button>
          </form>
        )}
        <AnimatePresence>
          {coupon.error && (
            <m.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-sm text-danger">
              {coupon.error.message}
            </m.p>
          )}
        </AnimatePresence>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-3.5">
        <PriceBreakdown price={booking.price} coupon={booking.couponCode} itemsLabel={itemsLabel} />
      </section>

      <p className="flex gap-2 text-[13px] text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {policy}
      </p>
    </div>
  );
}

const FIELD = "h-[48px] w-full rounded-xl border-[1.5px] bg-surface px-3 text-[15px] outline-none transition-[border-color,box-shadow] focus:border-brand focus:shadow-[0_0_0_4px_var(--color-tint)]";

interface DetailsProps {
  attendee: Attendee;
  onChange: (a: Attendee) => void;
  fields: FormField[];
  showErrors: boolean;
}

/** Name, phone, email and the host's optional questions. Shared by the signed-in and signed-out review. */
function DetailsCard({ details }: { details: DetailsProps }) {
  const errs = details.showErrors ? reviewDetailsErrors(details.fields, details.attendee) : {};
  const set = (p: Partial<Attendee>) => details.onChange({ ...details.attendee, ...p });
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <h2 className="text-[18px] font-semibold">Your details</h2>
      <div className="grid grid-cols-2 gap-2.5">
        <Field id="rv-name" label="Name" error={errs.name}>
          <input id="rv-name" value={details.attendee.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" className={cn(FIELD, errs.name ? "border-danger" : "border-line-strong")} />
        </Field>
        <Field id="rv-phone" label="Phone" error={errs.phone}>
          <input
            id="rv-phone"
            value={details.attendee.phone}
            inputMode="numeric"
            autoComplete="tel-national"
            onChange={(e) => set({ phone: e.target.value.replace(/\D/g, "").slice(0, 10) })}
            className={cn(FIELD, errs.phone ? "border-danger" : "border-line-strong")}
          />
        </Field>
      </div>
      <Field id="rv-email" label="Email for tickets" error={errs.email}>
        <input
          id="rv-email"
          type="email"
          value={details.attendee.email ?? ""}
          placeholder="you@example.com"
          autoComplete="email"
          onChange={(e) => set({ email: e.target.value.trim() })}
          className={cn(FIELD, errs.email ? "border-danger" : "border-line-strong")}
        />
      </Field>
      {details.fields.map((f) => (
        <Field key={f.id} id={`rv-${f.id}`} label={`Host asks: ${f.label}`} error={errs[f.id]}>
          {f.type === "select" && f.options?.length ? (
            <Select
              id={`rv-${f.id}`}
              value={details.attendee.answers[f.id] ?? ""}
              onChange={(val) => set({ answers: { ...details.attendee.answers, [f.id]: val } })}
              className={cn(FIELD, "border-line-strong")}
            >
              <option value="">{f.required ? "Choose one" : "Skip"}</option>
              {f.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </Select>
          ) : (
            <input
              id={`rv-${f.id}`}
              value={details.attendee.answers[f.id] ?? ""}
              inputMode={f.type === "number" || f.type === "phone" ? "numeric" : undefined}
              placeholder={f.options?.join(" / ")}
              onChange={(e) => set({ answers: { ...details.attendee.answers, [f.id]: e.target.value } })}
              className={cn(FIELD, errs[f.id] ? "border-danger" : "border-line-strong")}
            />
          )}
        </Field>
      ))}
    </section>
  );
}

/**
 * The review screen before sign-in: the order and who it is for, with nothing held yet. Seats are
 * held and the final price worked out (fees, and any offer tied to the buyer) once the number is verified.
 */
export function GuestReview({
  card,
  title,
  where,
  children,
  subtotal,
  details,
  onBack,
  policy,
  noFee,
}: {
  /** The listing charges no convenience fee: say so instead of promising fees at the next step. */
  noFee?: boolean;
  card: ListingCard;
  title: string;
  where: string;
  /** The order lines. */
  children: React.ReactNode;
  subtotal: number;
  details?: DetailsProps;
  onBack: () => void;
  policy: string;
}) {
  return (
    <div className="flex flex-col gap-3.5">
      <section className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3.5">
        <Cover media={card.media} tone={card.tone} icon={card.icon} alt="" sizes="58px" className="size-[60px] flex-none rounded-xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-[15px] font-semibold leading-snug">{title}</h2>
          <p className="truncate text-[13px] text-muted">{where}</p>
        </div>
        <button type="button" onClick={onBack} className="flex-none text-[13px] font-semibold text-brand">
          Edit
        </button>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3.5" aria-labelledby="gr-order">
        <h2 id="gr-order" className="text-[18px] font-semibold">
          Your order
        </h2>
        {children}
        <div className="flex items-baseline justify-between border-t border-line pt-3 text-sm">
          <span className="font-semibold">Subtotal</span>
          <span className="text-[17px] font-semibold tabular-nums">{formatINR(subtotal, { free: "Free" })}</span>
        </div>
        {subtotal > 0 && <p className="text-[13px] text-muted">{noFee ? "No booking fee. Any offer you qualify for is applied" : "Convenience fee, GST and any offer you qualify for are added"} once your number is verified. Nothing is charged before you see the final total.</p>}
      </section>

      {details && <DetailsCard details={details} />}

      <p className="rounded-2xl bg-tint p-3.5 text-[13px] text-ink-2">
        Next we send a one-time code to your number. That is all the sign-up there is: your tickets and future bookings are kept under it.
      </p>

      <p className="flex gap-2 text-[13px] text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {policy}
      </p>
    </div>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-ink-2">
        {label}
      </label>
      {children}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
