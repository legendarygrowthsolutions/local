"use client";

import { useRef, useState } from "react";
import { BadgeCheck, Check, CreditCard, Search, UserPlus } from "lucide-react";
import type { EntryMode, OpsBookingView, OpsCardSummary, OpsCardView, OpsFindGuestResult, OpsTicketLine } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { tagLabel } from "@/lib/discounts/engine";
import { cardCredits, hasTag, holdings, isPhone, readQuery, type Holding } from "@/lib/ops/boxoffice";
import { LOOKUP_HINT } from "@/lib/ops/lookup";
import { roveArrows, useShortcut } from "@/lib/ops/use-shortcuts";
import { cn } from "@/lib/utils";
import { Card, ErrorNote, Field, fieldCls, KeyButton, MemberTags, rupees, SectionTitle } from "../ui";

export type Step = "find" | "guest" | "add" | "link";
const STEPS: { key: Step; label: string }[] = [
  { key: "find", label: "Find" },
  { key: "guest", label: "Guest" },
  { key: "add", label: "Add" },
  { key: "link", label: "Link card" },
];

/** Find → Guest → Add → Link card, at a glance. Steps that can be opened now are buttons. */
export function StepBar({ current, done, open, onGo, badge, cards = true }: { current: Step; done: Step[]; open: Partial<Record<Step, boolean>>; onGo: (s: Step) => void; badge?: Partial<Record<Step, string>>; /** False at an event without tap cards: there is no "Link card" step. */ cards?: boolean }) {
  const steps = cards ? STEPS : STEPS.filter((s) => s.key !== "link");
  return (
    <nav aria-label="Box office steps" onKeyDown={roveArrows}>
      <ol className={cn("grid gap-1.5", cards ? "grid-cols-4" : "grid-cols-3")}>
        {steps.map((s, i) => {
          const on = s.key === current;
          const finished = done.includes(s.key) && !on;
          const can = !on && !!open[s.key];
          return (
            <li key={s.key} className="min-w-0">
              <button
                type="button"
                aria-current={on ? "step" : undefined}
                disabled={!can}
                onClick={() => onGo(s.key)}
                className={cn(
                  "flex h-12 w-full min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold sm:text-base",
                  on ? "bg-brand text-on-brand" : finished ? "bg-tint text-brand-ink" : "bg-field text-ink-2",
                  !on && !can && "opacity-60",
                )}
              >
                <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs", on ? "bg-white/20" : "bg-surface")}>{finished ? <Check className="size-3.5" aria-hidden /> : i + 1}</span>
                <span className="truncate">{s.label}</span>
                {badge?.[s.key] && <span className="hidden shrink-0 rounded-full bg-spark px-1.5 text-xs text-spark-ink sm:inline">{badge[s.key]}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Several guests for one mobile number (each booked with it, or one account and bookings made for that number): who
 * they are, to pick one. The box office, the gate, card issue and counter sale all show this same list.
 * `cards`: show how many tap cards each has. `autoFocus`: the first one takes the keyboard (arrows move, Enter picks).
 */
export function GuestPicker({ guests, phone, onPick, cards = true, autoFocus }: { guests: OpsBookingView[]; phone: string | null; onPick: (g: OpsBookingView) => void; cards?: boolean; autoFocus?: boolean }) {
  return (
    <Card>
      <SectionTitle>{guests.length} guests with {phone ?? "this number"}: pick one</SectionTitle>
      <ul className="flex flex-col gap-2" onKeyDown={roveArrows}>
        {guests.map((g, i) => {
          const waiting = [...g.entries, ...g.addons].reduce((s, e) => s + e.remaining, 0);
          return (
            <li key={g.id}>
              <button type="button" autoFocus={autoFocus && i === 0} onClick={() => onPick(g)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl bg-field px-4 py-2 text-left text-base hover:bg-tint">
                <span className="min-w-0">
                  <b className="block truncate">{g.name}</b>
                  <span className="font-mono text-sm text-muted">{g.code}</span>
                  <MemberTags tags={g.memberTags} className="mt-1" />
                </span>
                <span className="shrink-0 text-right text-sm font-semibold">{waiting > 0 ? `${waiting} unused` : "Nothing unused"}{cards && g.cards.length > 0 && <span className="block font-normal text-muted">{g.cards.length} card{g.cards.length === 1 ? "" : "s"}</span>}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Step 1: what the guest says at the counter (booking ID or mobile number), the matches, or a walk-in. */
export function FindStep({ busy, error, result, onFind, onPick, onWalkIn, cards = true }: { busy: boolean; error: unknown; result: OpsFindGuestResult | null; onFind: (q: string) => void; onPick: (g: OpsBookingView) => void; onWalkIn: (w: { name: string; phone: string }) => void; cards?: boolean }) {
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [walkIn, setWalkIn] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const read = readQuery(q);
  const none = result && result.guests.length === 0;
  // A number with no booking: the walk-in form opens with it filled in (once per search, so it can be cleared).
  const [seen, setSeen] = useState(result);
  if (seen !== result) {
    setSeen(result);
    setPhone(result?.guests.length === 0 ? result.phone ?? "" : "");
  }
  const shownPhone = phone;
  const showWalkIn = walkIn || !!none;

  useShortcut({ keys: ["/"], label: "Type a booking ID or mobile number", enabled: !busy, run: () => box.current?.focus() });
  useShortcut({ keys: ["w"], label: "New walk-in", enabled: !busy && !showWalkIn, run: () => setWalkIn(true) });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!read || busy) return;
    setWalkIn(false);
    onFind(read.value);
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
      <Card className="flex flex-col gap-3">
        <div>
          <p className="font-display text-2xl font-medium">Who is it?</p>
          <p className="text-base text-muted">Scan their ticket QR, or type their booking ID or mobile number.</p>
        </div>
        <form className="flex gap-2" onSubmit={submit}>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Booking ID or mobile number</span>
            <input ref={box} autoFocus value={q} onChange={(e) => setQ(e.target.value.toUpperCase())} placeholder="Booking ID (LCL…) or mobile number" autoComplete="off" autoCapitalize="characters" spellCheck={false} className={cn(fieldCls, "font-mono tracking-wider placeholder:font-sans placeholder:tracking-normal")} />
          </label>
          <Button type="submit" size="lg" loading={busy} disabled={!read}>
            <Search className="size-5" /> Find
          </Button>
        </form>
        {q.trim().length >= 3 && !read && <p className="text-sm font-semibold text-warn">{LOOKUP_HINT}.</p>}
        {error ? <ErrorNote error={error} permission="sell" /> : null}
      </Card>

      {result && result.guests.length > 1 && <GuestPicker guests={result.guests} phone={result.phone} onPick={onPick} cards={cards} />}

      {none && (
        <p role="status" className="rounded-2xl bg-warn-tint px-4 py-3 text-base font-semibold text-warn">
          {result.by === "code" ? "No booking with that ID for this event." : `No booking for ${result.phone}. Sell to them as a walk-in.`}
        </p>
      )}
      {cards && result && result.cards.length > 0 && <CardList title="Cards already issued to this number" cards={result.cards} />}

      {showWalkIn ? (
        <Card className="flex flex-col gap-3">
          <SectionTitle>New walk-in</SectionTitle>
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" autoFocus={walkIn} />
          <Field label={cards ? "Mobile (needed for a card)" : "Mobile (optional, for member discounts)"} value={shownPhone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="off" />
          {shownPhone && !isPhone(shownPhone) && <p className="text-sm font-semibold text-danger">Enter a 10-digit mobile number, or leave it empty.</p>}
          {!shownPhone && <p className="text-sm text-muted">{cards ? "No number is fine for a sale. A tap card needs one: every card belongs to a person." : "No number is fine for a sale. Member discounts and tags need one."}</p>}
          <KeyButton size="lg" block className="h-14" shortcut="Enter" disabled={!!shownPhone && !isPhone(shownPhone)} onClick={() => onWalkIn({ name: name.trim(), phone: shownPhone })}>
            <UserPlus className="size-5" /> Start walk-in sale
          </KeyButton>
        </Card>
      ) : (
        <KeyButton size="lg" variant="secondary" block className="h-14" shortcut="w" onClick={() => setWalkIn(true)}>
          <UserPlus className="size-5" /> New walk-in (no booking)
        </KeyButton>
      )}
    </div>
  );
}

export function CardList({ title, cards }: { title: string; cards: OpsCardSummary[] }) {
  return (
    <Card>
      <SectionTitle>{title}</SectionTitle>
      <ul className="flex flex-col gap-2">
        {cards.map((c) => (
          <li key={c.id} className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-field px-3 py-2 text-base">
            <span className="flex min-w-0 items-center gap-2 truncate">
              <CreditCard className="size-5 shrink-0 text-brand" aria-hidden />
              <span className="truncate font-mono font-semibold">{c.uid}</span>
              {c.status !== "active" && <span className="text-sm font-semibold uppercase text-danger">{c.status}</span>}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{rupees(c.cash)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What the guest bought, ticket by ticket: the VIP ticket, passes and add-ons by name, with the tags each one gives. */
export function TicketsBought({ tickets }: { tickets: OpsTicketLine[] }) {
  if (tickets.length === 0) return null;
  const KIND: Record<OpsTicketLine["kind"], string> = { standard: "Ticket", entry: "Entry", addon: "Add-on", pass: "Pass" };
  return (
    <Card>
      <SectionTitle>Tickets bought</SectionTitle>
      <ul className="flex flex-col divide-y divide-line text-base">
        {tickets.map((t, i) => (
          <li key={i} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <b className="block [overflow-wrap:anywhere]">{t.qty} × {t.name}</b>
              <span className="text-sm text-muted">{KIND[t.kind] ?? "Ticket"} · {t.dayLabel ?? "every day"} · <span className="font-mono">{t.bookingCode}</span></span>
            </span>
            <MemberTags tags={t.tags} className="shrink-0" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

const STATE_NOTE: Record<Holding["state"], (h: Holding, cards: boolean) => React.ReactNode> = {
  to_card: (h, cards) => (cards ? <span className="rounded-lg bg-spark px-2 py-0.5 text-spark-ink">{h.remaining} not on a card yet</span> : <span className="rounded-lg bg-spark px-2 py-0.5 text-spark-ink">{h.remaining} unused</span>),
  on_qr: (h) => <span className="rounded-lg bg-field px-2 py-0.5 text-ink-2">{h.remaining} on the ticket QR</span>,
  done: (_h, cards) => <span className="text-muted">{cards ? "Used or on a card" : "Used"}</span>,
};

/** Step 2: everything the guest holds, their cards, and VIP tags. */
export function GuestSummary({ guest, entryMode, allTags, onTag, tagBusy, tagError, onNext, cards = true }: { guest: OpsBookingView; entryMode: EntryMode; allTags: string[]; onTag?: (tag: string, on: boolean) => void; tagBusy?: boolean; tagError?: unknown; onNext?: () => void; /** False at an event without tap cards. */ cards?: boolean }) {
  const list = holdings(guest, entryMode);
  const waiting = list.filter((h) => h.state === "to_card").reduce((s, h) => s + h.remaining, 0);
  const qrEntry = list.some((h) => h.kind === "entry" && h.state === "on_qr");
  const tagsOff = !isPhone(guest.phone);
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-3xl bg-feature p-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display text-3xl font-medium leading-tight [overflow-wrap:anywhere]">{guest.name}</p>
            <p className="text-base opacity-90">{guest.phone ? `${guest.phone} · ` : "No number · "}<span className="font-mono">{guest.code}</span></p>
            <MemberTags tags={guest.memberTags} onDark className="mt-1.5" />
          </div>
          {onNext && (
            <KeyButton variant="onDark" className="h-12 shrink-0" shortcut="Escape" shortcutLabel="Next guest" onClick={onNext}>Next guest</KeyButton>
          )}
        </div>
        {waiting > 0 && cards && <p className="mt-3 text-lg font-semibold">{waiting} bought, not on a card yet</p>}
        {guest.amountDue > 0 && <p className="mt-3 rounded-xl bg-surface px-3 py-2 text-base font-semibold text-danger">{rupees(guest.amountDue)} still to pay on a booking. {cards ? "Nothing from that booking can go on a card until it is paid." : "That booking can't be used until it is paid."}</p>}
      </div>

      <TicketsBought tickets={guest.tickets} />

      <Card>
        <SectionTitle>{guest.tickets.length > 0 ? "What that gives them" : "Bought"}</SectionTitle>
        {list.length === 0 ? <p className="text-base text-muted">Nothing yet.</p> : (
          <ul className="flex flex-col divide-y divide-line text-base">
            {list.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2">
                <span className={cn("min-w-0", h.state === "done" && "text-muted")}>
                  <b className="block [overflow-wrap:anywhere]">{h.qty} × {h.label}</b>
                  <span className="text-sm text-muted">{h.kind === "entry" ? "Entry" : "Add-on"} · {h.dayLabel ?? "any day"}{h.validToday ? " · today" : ""}</span>
                </span>
                <span className="shrink-0 text-right text-sm font-semibold">{STATE_NOTE[h.state](h, cards)}</span>
              </li>
            ))}
          </ul>
        )}
        {qrEntry && <p className="mt-2 text-sm text-muted">{entryMode === "qr" ? "Entry stays on the ticket QR: the gate scans it. It doesn't go on a card." : "A pass's entry stays on the ticket QR: the gate scans it."}</p>}
      </Card>

      {!cards ? null : guest.cards.length > 0 ? <CardList title="Cards" cards={guest.cards} /> : <p className="rounded-2xl bg-field px-4 py-3 text-base font-semibold">No card yet.</p>}

      {allTags.length > 0 && (
        <Card>
          <SectionTitle>Member tags</SectionTitle>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Member tags">
            {allTags.map((t) => {
              const on = hasTag(guest, t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  disabled={tagBusy || tagsOff || !onTag}
                  onClick={() => onTag?.(t, !on)}
                  className={cn("inline-flex h-12 items-center gap-1.5 rounded-xl border-2 px-4 text-base font-semibold disabled:opacity-50", on ? "border-spark bg-spark text-spark-ink" : "border-line-strong bg-surface text-ink")}
                >
                  {on ? <BadgeCheck className="size-5" aria-hidden /> : null} {tagLabel(t)}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-sm text-muted">{tagsOff ? cards ? "This booking has no mobile number. A tag belongs to a person: sell or link a card with their number first." : "This booking has no mobile number. A tag belongs to a person: sell to them with their number first." : "A tag follows their number: member discounts apply at every stall and booking."}</p>
          {tagError ? <ErrorNote error={tagError} /> : null}
        </Card>
      )}
    </div>
  );
}

/** A card as it stands now: money, then credits (entry first) with their day. Sits on a coloured ResultPanel. */
export function CardNow({ card }: { card: OpsCardView }) {
  const credits = cardCredits(card);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-base"><span className="font-mono font-semibold">{card.card.uid}</span>{card.card.holderName ? ` · ${card.card.holderName}` : ""}</p>
      <MemberTags tags={card.memberTags} onDark />
      {credits.length === 0 ? <p className="text-base opacity-90">No credits on this card.</p> : (
        <ul className="flex flex-col gap-1 rounded-2xl bg-white/15 p-3 text-base">
          {credits.map((c) => (
            <li key={c.purse} className="flex justify-between gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]"><b>{c.balance} × {c.label}</b> · {c.dayLabel ?? "any day"}{c.entry ? " · entry" : ""}</span>
              <span className="shrink-0 opacity-90">{c.validToday ? "today" : "not today"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
