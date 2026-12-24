"use client";

import { AnimatePresence, m } from "motion/react";
import { toast } from "sonner";
import { useRazorpayCheckout } from "./use-razorpay";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronUp } from "lucide-react";
import { richTextIsEmpty, termsToAccept, type Booking, type HoldRequest } from "@/contracts";
import { useAvailability, useFestivalHeld, useHold, useMe, useUpdateAttendee, useUpdateMe } from "@/lib/api/hooks";
import { NO_HELD_ENTRY } from "@/lib/festival/cart";
import { useDraft } from "@/stores/booking-draft";
import { Button } from "@/components/ui/button";
import { Cover } from "@/components/ui/cover";
import { Logo } from "@/components/ui/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatMins, formatRange, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { buildScreens, type ScreenId } from "./screens";
import { locationLine } from "./location";
import { selectionSummary, TicketSelect } from "./ticket-select";
import { FestivalBreakdown, FestivalSelect } from "./festival-select";
import { festivalCart, festivalPick, matchedDraft, pickSummary } from "./festival-format";
import { SlotSelect, slotSummary } from "./slot-select";
import { DetailsForm, detailsErrors } from "./details-form";
import { GuestReview, Review, reviewDetailsErrors } from "./review";
import { SignInSheet } from "./sign-in-sheet";
import { HoldChip } from "./hold-timer";
import { TermsAgree } from "./terms-agree";
import { draftKey, type JourneyTarget } from "./types";
import { useDraftHydrated } from "./use-hydrated";
import { urlId } from "@/lib/url-id";
import { isFromElsewhere, sourcePolicy } from "@/lib/source-terms";

/** `payDirect`: Razorpay's script URL when "Proceed to pay" should open Checkout here (no separate payment screen). */
export function Journey({ target, payDirect = null }: { target: JourneyTarget; payDirect?: string | null }) {
  const hydrated = useDraftHydrated();
  if (!hydrated) return <JourneySkeleton />;
  return <JourneyInner target={target} payDirect={payDirect} />;
}

function JourneyInner({ target, payDirect }: { target: JourneyTarget; payDirect: string | null }) {
  const direct = useRazorpayCheckout(payDirect ?? "");
  useEffect(() => {
    if (direct.error) toast.error(direct.error, { duration: 20_000 });
  }, [direct.error]);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const token = params.get("t");
  const stepHref = (s: string) => `${pathname}?${new URLSearchParams({ ...(token ? { t: token } : {}), step: s })}`;
  const { data: me, isPending: meLoading } = useMe();
  const key = draftKey(target);
  const { draft, patch, clear } = useDraft(key);
  const tpl = target.detail.template;
  const listing = target.kind === "e" ? target.detail.listing : null;
  const screens = useMemo(() => buildScreens(tpl, listing), [tpl, listing]);
  const requested = (params.get("step") as ScreenId | null) ?? screens[0].id;
  const [showErrors, setShowErrors] = useState(false);
  const [held, setHeld] = useState<{ booking: Booking | null; busy: boolean }>({ booking: null, busy: false });
  const confirmFree = useHold();
  const saveAttendee = useUpdateAttendee(held.booking?.id ?? "");
  // Sign-in is the last step: it opens over the booking when the next move needs an account.
  const [signInOpen, setSignInOpen] = useState(false);
  const updateMe = useUpdateMe();

  // Slot availability (shared cache with SlotSelect) for the summary.
  const venueId = target.kind === "v" ? target.detail.venue.id : "";
  const sport = target.kind === "v" ? (draft.sport && target.detail.venue.sports.includes(draft.sport) ? draft.sport : target.detail.venue.sports[0]) : undefined;
  const avail = useAvailability(venueId, sport, draft.date);

  // Multi-day events (listing.festival.enabled) pick people, days, add-ons and a pass on one screen.
  // The order and its price come from the same functions the server uses, so the bar always shows what the hold will cost.
  const festivalDetail = target.kind === "e" && target.detail.listing.festival?.enabled ? target.detail : null;
  const festivalSessions = useMemo(() => (target.kind === "e" ? target.festivalSessions : undefined) ?? festivalDetail?.sessions ?? [], [target, festivalDetail]);
  const [now] = useState(() => new Date());
  const heldQ = useFestivalHeld(festivalDetail?.listing.id ?? "", me?.id, !!festivalDetail);
  const heldEntry = heldQ.data ?? NO_HELD_ENTRY;
  const fest = useMemo(() => {
    if (!festivalDetail) return null;
    const matched = matchedDraft(festivalDetail.ticketTypes, festivalSessions, draft, heldEntry, now, festivalDetail.template.rules.maxPerOrder);
    const pick = festivalPick(festivalDetail.ticketTypes, festivalSessions, matched, heldEntry, now);
    return { draft: matched, pick, cart: festivalCart(festivalDetail.ticketTypes, festivalSessions, pick, { now, maxPerType: festivalDetail.template.rules.maxPerOrder, held: heldEntry }) };
  }, [festivalDetail, festivalSessions, draft, heldEntry, now]);
  // Don't hold until we know what the buyer already has: otherwise they could pay twice for entry.
  const festReady = !fest || (!meLoading && (!me || !heldQ.isLoading));
  const festProblem = fest?.cart.issues.find((i) => i.code !== "empty")?.message ?? null;
  const [orderOpen, setOrderOpen] = useState(false);

  // ----- selection state -----
  const ticketSel = target.kind === "e" && !fest ? selectionSummary(target.detail, draft) : null;
  const slotSel = target.kind === "v" ? slotSummary(target.detail, draft, avail.data && avail.data.sport === sport ? avail.data : undefined) : null;
  const hasSelection = fest ? fest.pick.selection.length > 0 : target.kind === "e" ? (ticketSel?.qty ?? 0) > 0 : !!slotSel;
  const attendee = draft.attendee ?? { name: me?.name ?? "", phone: me?.phone ?? "", answers: {} };
  const fields = listing?.formFields ?? [];
  const detailsOk = Object.keys(detailsErrors(fields, attendee)).length === 0;
  // Review edits who it's for when there's no separate details screen (wireframe 12).
  const reviewEditsDetails = !screens.some((s) => s.id === "details");
  const reviewFields = fields.filter((f) => !f.required);
  // The event's terms: shown on the first screen; agreeing is required there when the organiser asks.
  const terms = listing?.terms && !richTextIsEmpty(listing.terms.doc) ? listing.terms : null;
  const mustAgree = !!listing && !!termsToAccept(listing);
  const agreed = !mustAgree || !!draft.termsAccepted;

  // Guard: you can't land on a later screen without a selection (or without agreeing to the terms).
  const idx = Math.max(0, screens.findIndex((s) => s.id === requested));
  const current = (!hasSelection || !agreed) && idx > 0 ? screens[0] : screens[idx];
  const stepNo = screens.indexOf(current) + 1;

  // Venue page's sport picker deep-links here with ?sport=
  useEffect(() => {
    const s = params.get("sport");
    if (target.kind === "v" && s && s !== draft.sport && target.detail.venue.sports.includes(s)) patch({ sport: s, resourceId: "any", sel: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (current.id === "details" && !draft.attendee && me) patch({ attendee: { name: me.name ?? "", phone: me.phone, answers: {} } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.id, me]);

  const go = (id: ScreenId) => {
    setShowErrors(false);
    router.push(stepHref(id), { scroll: true });
  };

  const request = (): HoldRequest => {
    const att = draft.attendee ?? (me ? { name: me.name ?? "", phone: me.phone, answers: {} } : undefined);
    if (target.kind === "v") {
      return { kind: "venue", targetId: target.detail.venue.id, slots: { resourceId: draft.sel!.resourceId, date: avail.data!.date, startMins: draft.sel!.startMins, endMins: draft.sel!.endMins }, attendee: att };
    }
    const acceptTerms = mustAgree ? !!draft.termsAccepted : undefined;
    if (fest) return { kind: "listing", targetId: target.detail.listing.id, shareToken: token, acceptTerms, sessionId: null, tickets: fest.pick.selection, attendee: att };
    return {
      kind: "listing",
      targetId: target.detail.listing.id,
      shareToken: token,
      acceptTerms,
      sessionId: draft.passMode ? null : draft.sessionId ?? null,
      tickets: Object.entries(draft.tickets)
        .filter(([, q]) => q > 0)
        .map(([ticketTypeId, qty]) => ({ ticketTypeId, qty })),
      attendee: att,
    };
  };

  const next = () => {
    setOrderOpen(false);
    const i = screens.indexOf(current);
    const nextScreen = screens[i + 1];
    if (current.id === "details" && !detailsOk) return setShowErrors(true);
    if (current.id === "select" && !agreed) {
      setShowErrors(true);
      // The box sits below the ticket list: bring it into view so the block isn't silent.
      const box = document.getElementById("terms-agree");
      box?.scrollIntoView({ behavior: "smooth", block: "center" });
      box?.focus({ preventScroll: true });
      return;
    }
    // Nobody signs in to browse or fill things in: the account comes last, on the review screen or,
    // where there is none (a free RSVP), right before the place is confirmed.
    if (nextScreen) return go(nextScreen.id);
    if (!me) return setSignInOpen(true);
    confirmNow();
  };

  // No review screen (free RSVP): confirm straight away.
  const confirmNow = () =>
    confirmFree.mutate(request(), {
      onSuccess: (b) => {
        clear();
        router.replace(`/book/done/${urlId(b.id)}`);
      },
    });

  // The buyer has just proved their number. On review the hold starts by itself now that there is an
  // account (Review mounts); a free RSVP is confirmed here. A first-time buyer keeps the name they typed.
  const onSignedIn = (user: { name: string | null }) => {
    setSignInOpen(false);
    const typed = draft.attendee?.name?.trim();
    if (!user.name && typed && typed.length >= 2) updateMe.mutate({ name: typed });
    if (current.id !== "review") confirmNow();
  };

  const back = () => {
    if (stepNo > 1) router.back();
    else router.push(target.detail.card.href);
  };

  // ----- CTA + summary text -----
  let summary: React.ReactNode = null;
  let total: number | null = null;
  if (fest) {
    total = fest.cart.total;
    summary = pickSummary(fest.pick);
  } else if (target.kind === "e" && ticketSel) {
    total = ticketSel.subtotal;
    summary = ticketSel.qty > 0 ? `${ticketSel.qty} ${tpl.bookingMode === "registration" ? "team" : tpl.bookingMode === "rsvp" ? (ticketSel.qty > 1 ? "people" : "person") : ticketSel.qty > 1 ? "tickets" : "ticket"}` : "Nothing selected yet";
  } else if (target.kind === "v") {
    total = slotSel?.price ?? 0;
    summary =
      slotSel && draft.sel && avail.data
        ? `${slotSel.resource.name} · ${formatDate(avail.data.date).replace(",", "")} · ${formatMins(draft.sel.startMins, { compact: true })}–${formatMins(draft.sel.endMins, { compact: true })}`
        : "Pick a time slot";
  }
  const summaryText = summary;
  // Before anything is picked, show the starting price as a hint instead of a "Free" / ₹0 total.
  const priceFrom = target.detail.card.priceFrom;
  const hint = current.id !== "review" && !hasSelection ? (priceFrom ? `from ${formatINR(priceFrom)}` : "Free entry") : null;
  let ctaLabel = "Continue";
  // A festival order must also pass every rule the server checks (stock, limits, entry for each add-on).
  let ctaDisabled = !hasSelection || (!!fest && !fest.cart.ok);
  let ctaLoading = confirmFree.isPending;
  let onCta = next;
  if (current.id === "review" && !me) {
    // Signed out: nothing is held yet, so this is the order's own total, before fees.
    summary = "Subtotal";
    ctaLabel = meLoading ? "Continue" : "Verify number to continue";
    ctaDisabled = meLoading || !hasSelection || (!!fest && !fest.cart.ok);
    ctaLoading = false;
    onCta = () => {
      if (reviewEditsDetails && Object.keys(reviewDetailsErrors(reviewFields, attendee)).length) return setShowErrors(true);
      setSignInOpen(true);
    };
  } else if (current.id === "review") {
    total = held.booking?.price.total ?? null;
    summary = held.booking ? "Total payable" : "Holding your spot…";
    ctaLabel = held.booking ? (held.booking.price.total > 0 ? `Proceed to pay ${formatINR(held.booking.price.total)}` : "Confirm") : "Proceed to pay";
    ctaDisabled = !held.booking;
    ctaLoading = held.busy || saveAttendee.isPending || direct.opening;
    onCta = () => {
      if (!held.booking) return;
      const id = held.booking.id;
      // Straight into Razorpay when this event can (see payDirect); otherwise the payment screen.
      const pay = () => (payDirect && held.booking!.price.total > 0 ? void direct.start(id) : router.push(`/book/pay/${urlId(id)}`));
      if (!reviewEditsDetails) return pay();
      if (Object.keys(reviewDetailsErrors(reviewFields, attendee)).length) return setShowErrors(true);
      saveAttendee.mutate(attendee, { onSuccess: pay });
    };
  } else if (!screens[screens.indexOf(current) + 1]) {
    ctaLabel = tpl.bookingMode === "rsvp" ? "Confirm RSVP" : "Confirm";
  }
  const stepper = [
    tpl.bookingMode === "slot" ? "Slot" : tpl.bookingMode === "registration" ? "Division" : tpl.bookingMode === "rsvp" ? "RSVP" : "Tickets",
    ...(screens.some((x) => x.id === "details" || x.id === "review") ? ["Details"] : []),
    tpl.pricing === "free" ? "Done" : "Payment",
  ];
  const stepperAt = current.id === "select" ? 0 : 1;

  const policy =
    target.kind === "e" && isFromElsewhere(target.detail.listing)
      ? sourcePolicy(target.detail.listing.thingsToKnow)
      : tpl.cancellation.policy === "none"
      ? "Non-refundable."
      : tpl.cancellation.policy === "full_until"
        ? `Free cancellation up to ${tpl.cancellation.hoursBefore} hours before the start. Fees are non-refundable.`
        : `${tpl.cancellation.refundPct}% refund up to ${tpl.cancellation.hoursBefore} hours before the start.`;

  const title = target.kind === "e" ? target.detail.listing.title : target.detail.venue.name;
  const firstSession = target.kind === "e" && !fest ? ticketSel?.session ?? target.detail.sessions[0] : null;
  const showOrder = !!fest && current.id !== "review" && (fest.cart.lines.length > 0 || fest.pick.days.some((x) => x.selected));

  const headerSub =
    target.kind === "e"
      ? [target.detail.listing.venueName, target.detail.sessions.length > 1 ? target.detail.card.whenLabel : firstSession ? formatDate(fromISO(firstSession.startsAt).ymd) : null].filter(Boolean).join(" · ")
      : target.detail.area.name;
  const headerTitle =
    target.kind === "v" ? `${target.detail.sports.find((x) => x.slug === sport)?.name ?? "Courts"} · ${target.detail.venue.name}` : title;
  const onReview = current.id === "review";

  return (
    <div className="min-h-dvh pb-32 md:pb-16">
      {/* Phone header (wireframes 09, 11, 12) */}
      <div className="sticky top-0 z-30 bg-ground/95 px-5 pb-1 pt-4 backdrop-blur-md md:hidden">
        <div className="flex h-11 items-center gap-1.5">
          <button type="button" onClick={back} className="-ml-2.5 grid size-11 flex-none place-items-center" aria-label="Back">
            <ChevronLeft className="size-[24px]" strokeWidth={1.8} />
          </button>
          {onReview ? (
            <>
              <h1 className="min-w-0 flex-1 truncate font-display text-2xl font-medium">{current.title}</h1>
              <HoldChip expiresAt={held.booking?.holdExpiresAt} />
            </>
          ) : (
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[15px] font-semibold">{headerTitle}</h1>
              <p className="truncate text-xs text-muted">{headerSub}</p>
            </div>
          )}
        </div>
        {!onReview && target.kind === "e" && <Stepper labels={stepper} at={stepperAt} className="mt-3.5" />}
      </div>
      {/* Desktop header */}
      <div className="hidden border-b border-line bg-surface md:block">
        <div className="mx-auto flex h-[72px] max-w-[1100px] items-center gap-6 px-8">
          <Logo href={target.detail.card.href.split("/").slice(0, 2).join("/")} />
          <Stepper labels={stepper} at={stepperAt} className="max-w-md flex-1" />
          <Link href={target.detail.card.href} className="ml-auto text-sm font-semibold text-muted hover:text-ink">
            Cancel
          </Link>
        </div>
      </div>

      <div className="mx-auto grid max-w-[1100px] gap-10 px-5 pt-4 md:grid-cols-[minmax(0,1fr)_360px] md:px-8 md:pt-10">
        <div className="min-w-0">
          <div className="mb-6 hidden items-center justify-between gap-4 md:flex">
            <h1 className="font-display text-3xl font-medium">{onReview ? current.title : headerTitle}</h1>
            {onReview && <HoldChip expiresAt={held.booking?.holdExpiresAt} />}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <m.div key={current.id} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
              {current.id === "select" &&
                (festivalDetail && fest ? (
                  <FestivalSelect d={festivalDetail} draft={fest.draft} patch={patch} pick={fest.pick} cart={fest.cart} held={heldEntry} signedIn={!!me} policy={policy} />
                ) : target.kind === "e" ? (
                  <TicketSelect d={target.detail} draft={draft} patch={patch} policy={policy} />
                ) : (
                  <SlotSelect d={target.detail} draft={draft} patch={patch} />
                ))}
              {current.id === "select" && terms && (
                <TermsAgree terms={terms} accepted={!!draft.termsAccepted} onChange={(termsAccepted) => patch({ termsAccepted })} showError={showErrors} />
              )}
              {current.id === "details" && (
                <DetailsForm fields={fields} attendee={attendee} onChange={(a) => patch({ attendee: a })} team={current.steps.includes("team_details")} showErrors={showErrors} />
              )}
              {current.id === "review" && (meLoading || (me && !festReady)) && <ReviewWaiting />}
              {current.id === "review" && !me && !meLoading && (
                <GuestReview
                  card={target.detail.card}
                  title={title}
                  where={[fest || !firstSession ? target.detail.card.whenLabel : formatDate(fromISO(firstSession.startsAt).ymd), target.kind === "e" ? target.detail.listing.venueName : target.detail.venue.name].filter(Boolean).join(" · ")}
                  subtotal={total ?? 0}
                  details={reviewEditsDetails ? { attendee, onChange: (a) => patch({ attendee: a }), fields: reviewFields, showErrors } : undefined}
                  onBack={() => router.replace(stepHref("select"))}
                  policy={policy}
                  noFee={tpl.fees.convenienceFeePct === 0 && tpl.fees.convenienceFeeFlat === 0}
                >
                  {fest ? (
                    <FestivalBreakdown pick={fest.pick} cart={fest.cart} />
                  ) : (
                    <ul className="flex flex-col gap-1.5 text-sm">
                      {ticketSel?.lines.map((l) => (
                        <li key={l.t.id} className="flex justify-between gap-3">
                          <span className="min-w-0">
                            {l.qty} × {l.t.name}
                          </span>
                          <span className="flex-none tabular-nums">{formatINR(l.qty * l.t.price, { free: "Free" })}</span>
                        </li>
                      ))}
                      {target.kind === "v" && (
                        <li className="flex justify-between gap-3">
                          <span className="min-w-0">{summaryText}</span>
                          <span className="flex-none tabular-nums">{formatINR(total ?? 0, { free: "Free" })}</span>
                        </li>
                      )}
                    </ul>
                  )}
                </GuestReview>
              )}
              {current.id === "review" && me && festReady && (
                <Review
                  festivalDays={festivalDetail ? festivalSessions : undefined}
                  entryMode={festivalDetail?.listing.festival?.entryMode}
                  request={request()}
                  card={target.detail.card}
                  onHeld={(b) => patch({ bookingId: b.id })}
                  onBack={() => router.replace(stepHref("select"))}
                  policy={policy}
                  onState={(booking, busy) => setHeld({ booking, busy })}
                  holdEnd={direct.hold}
                  details={reviewEditsDetails ? { attendee, onChange: (a) => patch({ attendee: a }), fields: reviewFields, showErrors } : undefined}
                />
              )}
              {(confirmFree.error || saveAttendee.error) && <p className="mt-4 text-sm text-danger">{(confirmFree.error ?? saveAttendee.error)!.message}</p>}
            </m.div>
          </AnimatePresence>
        </div>

        {/* Desktop summary */}
        <aside className="hidden md:block">
          <div className="sticky top-8 flex flex-col gap-5 rounded-3xl border border-line bg-surface p-5">
            <div className="flex gap-3">
              <Cover media={target.detail.card.media} tone={target.detail.card.tone} icon={target.detail.card.icon} alt="" className="size-16 shrink-0 rounded-xl" sizes="64px" />
              <div className="min-w-0">
                <p className="line-clamp-2 font-semibold leading-snug">{title}</p>
                <p className="truncate text-sm text-muted">{target.kind === "e" ? locationLine(target.detail.listing.venueName, target.detail.area?.name, target.detail.listing.address) : target.detail.area.name}</p>
              </div>
            </div>
            {firstSession && !draft.passMode && (
              <p className="rounded-xl bg-field px-3 py-2 text-sm">
                {formatDate(fromISO(firstSession.startsAt).ymd)} · {formatRange(firstSession.startsAt, firstSession.endsAt)}
              </p>
            )}
            {target.kind === "v" && avail.data && <p className="rounded-xl bg-field px-3 py-2 text-sm">{formatDate(avail.data.date)}</p>}
            {fest && <p className="rounded-xl bg-field px-3 py-2 text-sm">{target.detail.card.whenLabel}</p>}
            {fest && showOrder && <FestivalBreakdown pick={fest.pick} cart={fest.cart} />}
            {fest && festProblem && current.id !== "review" && <p className="rounded-xl bg-danger-tint px-3 py-2 text-[13px] font-semibold text-danger">{festProblem}</p>}
            <div className="flex items-baseline justify-between border-t border-line pt-4">
              <span className="text-sm text-muted">{summary}</span>
              {hint ? <span className="text-sm font-medium text-muted">{hint}</span> : <span className="text-2xl font-semibold">{total === null ? "-" : formatINR(total, { free: "Free" })}</span>}
            </div>
            <Button size="lg" block disabled={ctaDisabled} loading={ctaLoading} onClick={onCta} className="font-semibold">
              {ctaLabel}
            </Button>
            {!hint && current.id !== "review" && total !== null && total > 0 && <p className="-mt-2 text-center text-xs text-muted">{tpl.fees.convenienceFeePct === 0 && tpl.fees.convenienceFeeFlat === 0 ? "No booking fee" : "Convenience fee and GST shown at review"}</p>}
            {/* Below the button, so adding a ticket never moves the button out from under the cursor. */}
            {current.id !== "review" && target.kind === "e" && ticketSel && ticketSel.lines.length > 0 && (
              <ul className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm text-muted">
                {ticketSel.lines.map((l) => (
                  <li key={l.t.id} className="flex justify-between gap-2">
                    <span>
                      {l.qty} × {l.t.name}
                    </span>
                    <span className="tabular-nums">{formatINR(l.qty * l.t.price, { free: "Free" })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <SignInSheet open={signInOpen} onOpenChange={setSignInOpen} phone={draft.attendee?.phone} onVerified={onSignedIn} />

      {/* Phone bottom bar: summary + total + CTA, or one wide button on review */}
      <AnimatePresence>
        {fest && showOrder && orderOpen && (
          <m.button type="button" key="order-scrim" aria-label="Close order summary" onClick={() => setOrderOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-30 bg-black/40 md:hidden" />
        )}
      </AnimatePresence>
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface md:hidden">
        {/* Multi-day events: the order grouped by day, opened from the summary. */}
        <AnimatePresence initial={false}>
          {fest && showOrder && orderOpen && (
            <m.div key="order" id="fest-order" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden border-b border-line">
              <div className="max-h-[55dvh] overflow-y-auto px-5 pb-4 pt-4">
                <p className="mb-3 text-[18px] font-semibold">Your order</p>
                <FestivalBreakdown pick={fest.pick} cart={fest.cart} />
                {fest.cart.total > 0 && <p className="mt-3 text-xs text-muted">{tpl.fees.convenienceFeePct === 0 && tpl.fees.convenienceFeeFlat === 0 ? "No booking fee." : "Convenience fee and GST are added at review."}</p>}
              </div>
            </m.div>
          )}
        </AnimatePresence>
        {fest && festProblem && !onReview && (
          <p role="alert" className="truncate bg-danger-tint px-5 py-1.5 text-xs font-semibold text-danger">
            {festProblem}
          </p>
        )}
        <div className="flex min-h-[92px] items-center gap-4 px-5 pb-2">
          {!onReview && fest && showOrder && (
            <button type="button" onClick={() => setOrderOpen((o) => !o)} aria-expanded={orderOpen} aria-controls="fest-order" className="min-w-0 flex-1 text-left">
              <span className="flex items-center gap-1 text-xs text-muted">
                <span className="truncate">{summary}</span>
                <ChevronUp className={cn("size-3.5 flex-none transition-transform", orderOpen && "rotate-180")} aria-hidden />
                <span className="flex-none font-semibold text-brand">{orderOpen ? "Hide" : "Details"}</span>
              </span>
              <span className="block truncate text-2xl font-semibold leading-tight">{formatINR(total ?? 0, { free: hasSelection ? "Free" : "₹0" })}</span>
            </button>
          )}
          {!onReview && !(fest && showOrder) && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-muted">{summary}</p>
              {hint ? <p className="truncate text-[15px] font-medium leading-tight text-muted">{hint}</p> : <p className="truncate text-2xl font-semibold leading-tight">{total === null ? "-" : formatINR(total, { free: "Free" })}</p>}
            </div>
          )}
          <Button size="lg" disabled={ctaDisabled} loading={ctaLoading} onClick={onCta} className={cn("font-semibold", onReview ? "flex-1" : "px-8")}>
            {ctaLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** "Tickets ━ Details ━ Payment": labels and bars fill up to the current step (wireframe 09). */
function Stepper({ labels, at, className }: { labels: string[]; at: number; className?: string }) {
  return (
    <ol className={cn("flex items-center gap-1.5 text-xs font-semibold", className)} aria-label="Booking steps">
      {labels.map((l, i) => (
        <li key={l} className={cn("flex items-center gap-1.5", i < labels.length - 1 && "flex-1")} aria-current={i === at ? "step" : undefined}>
          <span className={i <= at ? "text-brand" : "text-subtle"}>{l}</span>
          {i < labels.length - 1 && <span className={cn("h-[3px] flex-1 rounded-full", i <= at ? "bg-brand" : "bg-line-strong")} aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

/** Review can't start the hold yet (still loading what the buyer already has for this event). */
function ReviewWaiting() {
  return (
    <div className="flex flex-col gap-3.5" aria-busy>
      <Skeleton className="h-[88px] rounded-2xl" />
      <Skeleton className="h-56 rounded-2xl" />
      <Skeleton className="h-12 rounded-xl" />
    </div>
  );
}

function JourneySkeleton() {
  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-4 pt-20 md:px-8">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-24 rounded-2xl" />
    </div>
  );
}
