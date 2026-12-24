"use client";

import { useState } from "react";
import { Check, Plus, Ticket } from "lucide-react";
import type { ListingDetail } from "@/contracts";
import type { Draft } from "@/stores/booking-draft";
import { CART_UNLIMITED, passAdmits, type CartResult, type FestivalSaleItem, type HeldEntry } from "@/lib/festival/cart";
import { Stepper } from "@/components/ui/stepper";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatRange, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { tagKey, tagLabel } from "@/lib/discounts/engine";
import { dayTitle, saleReason, withAddonEntry, type FestivalDayPick, type FestivalPick } from "./festival-format";
import { featuredFirst } from "@/components/listing/ticket-list";

type Patch = (p: Partial<Draft>) => void;

/**
 * The ticket picker for a multi-day event (`listing.festival.enabled`), in two plain steps: passes (every day), then
 * day tickets, each day with its own quantity and its add-ons as small chips under it. Add-ons are always on show;
 * picking one for a day without entry brings one entry with it. No head count: buyers pick as many of anything as they want. Ticket names stand on their own (descriptions aren't shown here), and things sold
 * only at the venue (channel "counter") aren't listed at all.
 *
 * It only edits the draft. The order itself (`pick`) and its price and problems (`cart`) are worked out by the journey
 * with `festivalPick` / `festivalCart`, the same maths the server runs, and passed in, so the picker, the summary bar
 * and the hold can't disagree.
 */
export function FestivalSelect({
  d,
  draft,
  patch,
  pick,
  cart,
  held,
  signedIn,
  policy,
}: {
  d: ListingDetail;
  draft: Draft;
  patch: Patch;
  pick: FestivalPick;
  cart: CartResult;
  held: HeldEntry;
  signedIn: boolean;
  policy?: string;
}) {
  const cap = d.template.rules.maxPerOrder;
  const issueFor = (ticketTypeId: string | undefined) => (ticketTypeId ? cart.issues.find((i) => i.ticketTypeId === ticketTypeId)?.message ?? null : null);
  const qtyOf = (id: string) => draft.tickets[id] ?? 0;
  const maxOf = (i: FestivalSaleItem) => Math.max(0, Math.min(i.ticket.perOrderMax, cap, i.remaining));
  const heldDays = pick.days.filter((x) => x.held && !held.pass);
  const covered = pick.passQty > 0 || held.pass;

  const setTickets = (tickets: Record<string, number>, days = draft.days) => patch({ tickets, days });
  /** Days whose entry came along with an add-on: it leaves again with the last add-on, unless the buyer set it themselves. */
  const [autoEntry, setAutoEntry] = useState<string[]>([]);
  /** Save the picks, adding one entry to any day that has add-ons but no way in. */
  const setWithEntry = (next: Record<string, number>, isCovered: boolean, auto = autoEntry) => {
    const { tickets, added } = withAddonEntry(next, pick.days, isCovered);
    setAutoEntry([...auto, ...added]);
    setTickets(tickets);
  };
  /** Entry for a day. Back to 0 with nothing else covering the day: its add-ons go too (they need entry). */
  const setEntry = (day: FestivalDayPick, q: number) => {
    const tickets = { ...draft.tickets, [day.entry!.ticket.id]: q };
    if (q === 0 && !covered && !day.held) for (const a of day.addons) delete tickets[a.ticket.id];
    setAutoEntry(autoEntry.filter((id) => id !== day.session.id));
    setTickets(tickets);
  };
  /** An add-on for a day. Added to a day nobody can enter yet: one entry comes with it. */
  const setAddon = (day: FestivalDayPick, id: string, q: number) => {
    const tickets = { ...draft.tickets, [id]: q };
    const auto = autoEntry.includes(day.session.id);
    if (auto && day.entry && !day.addons.some((a) => (tickets[a.ticket.id] ?? 0) > 0)) {
      delete tickets[day.entry.ticket.id];
      setWithEntry(tickets, covered, autoEntry.filter((x) => x !== day.session.id));
    } else setWithEntry(tickets, covered);
  };
  /** A pass. Taking the last one away leaves add-ons without entry: their days get one. */
  const setPass = (id: string, q: number) => {
    const tickets = { ...draft.tickets, [id]: q };
    setWithEntry(tickets, held.pass || pick.passes.some((p) => passAdmits(p.ticket) && (tickets[p.ticket.id] ?? 0) > 0));
  };

  const passes = featuredFirst(pick.passes.map((p) => ({ ...p, featured: p.ticket.featured })));
  const dayEntryTotal = pick.days.reduce((s, x) => s + (x.entry?.available ? x.entry.price : 0), 0);

  return (
    <div className="flex flex-col gap-7">
      {(held.pass || heldDays.length > 0) && (
        <p className="flex items-start gap-2.5 rounded-2xl bg-free-tint px-4 py-3 text-sm text-free" role="status">
          <Ticket className="mt-0.5 size-[20px] flex-none" aria-hidden />
          <span>
            <b>{held.pass ? "You already have a pass for this event." : `You already have entry for ${heldDays.map((x) => x.session.label).join(", ")}.`}</b>{" "}
            {held.pass ? "Entry is covered on every day: add extras to any day below." : "Add extras to those days, or tickets for anyone else."}
          </span>
        </p>
      )}

      {passes.length > 0 && (
        <section className="flex flex-col gap-2.5" aria-labelledby="fs-passes">
          <Heading id="fs-passes" title="Passes" sub={`Entry on all ${pick.days.length} days`} />
          <ul className="overflow-hidden rounded-[20px] border border-line bg-surface">
            {passes.map((p) => (
              <PassRow key={p.ticket.id} item={p} days={pick.days.length} qty={qtyOf(p.ticket.id)} max={maxOf(p)} onChange={(q) => setPass(p.ticket.id, q)} issue={issueFor(p.ticket.id)} dayEntryTotal={dayEntryTotal} />
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2.5" aria-labelledby="fs-days">
        <Heading id="fs-days" title="Day tickets" sub={covered ? "Your pass covers entry: add extras to any day" : "Adding an extra also adds that day's entry"} />
        <ul className="overflow-hidden rounded-[20px] border border-line bg-surface">
          {pick.days.map((day) => (
            <DayRow key={day.session.id} day={day} covered={covered} qtyOf={qtyOf} maxOf={maxOf} issueFor={issueFor} onEntry={(q) => setEntry(day, q)} onAddon={(id, q) => setAddon(day, id, q)} />
          ))}
        </ul>
      </section>

      {!signedIn && <p className="-mt-3 text-[13px] text-muted">Already booked for this event? Log in at the next step and we&apos;ll only charge for what you don&apos;t have yet.</p>}

      {policy && (
        <details className="border-t border-line pt-3 text-[13px] text-ink-2">
          <summary className="min-h-8 cursor-pointer font-semibold text-ink">Cancellation &amp; entry policy</summary>
          <p className="mt-1">{policy}</p>
          {d.listing.thingsToKnow.length > 0 && (
            <ul className="mt-2 list-disc pl-4">
              {d.listing.thingsToKnow.slice(0, 4).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
        </details>
      )}
    </div>
  );
}

function Heading({ id, title, sub }: { id: string; title: string; sub: string }) {
  return (
    <div>
      <h2 id={id} className="text-[20px] font-semibold leading-tight">
        {title}
      </h2>
      <p className="text-[13px] text-muted">{sub}</p>
    </div>
  );
}

/** One pass on sale now (the open tier of a pass product): name, what it includes on one line, price, quantity. */
function PassRow({ item, days, qty, max, onChange, issue, dayEntryTotal }: { item: FestivalSaleItem; days: number; qty: number; max: number; onChange: (q: number) => void; issue: string | null; dayEntryTotal: number }) {
  const t = item.ticket;
  const limited = t.qty < CART_UNLIMITED;
  const admits = t.includes?.entryAllDays ?? true;
  const includes = [
    ...(t.includes?.credits ?? []).map((c) => `${c.qty} × ${c.label}`),
    ...[...new Set((t.includes?.tags ?? []).map((tag) => tagLabel(tagKey(tag))))].map((tag) => (/\bmember$/i.test(tag) ? tag : `${tag} member`)),
  ];
  const saving = admits ? dayEntryTotal - item.price : 0;
  return (
    <li className={cn("flex flex-col gap-1.5 border-b border-line px-4 py-3.5 last:border-0", qty > 0 && "bg-tint/50")}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">
            {t.name}
            {limited && <span className="ml-1.5 inline-block whitespace-nowrap rounded-md bg-spark px-1.5 py-0.5 align-middle text-[11px] font-semibold leading-tight text-spark-ink">{item.remaining} left</span>}
          </p>
          <p className="text-[13px] text-muted">
            {[admits ? `All ${days} days` : null, ...includes].filter(Boolean).join(" · ")}
            {saving > 0 && <span className="font-semibold text-free"> · save {formatINR(saving)}</span>}
          </p>
        </div>
        <div className="flex flex-none flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <span className="text-right text-[17px] font-semibold tabular-nums">{formatINR(item.price, { free: "Free" })}</span>
          <Stepper value={qty} max={max} onChange={onChange} label={t.name} />
        </div>
      </div>
      {issue && <Problem>{issue}</Problem>}
    </li>
  );
}

/**
 * One day: date and hours, the entry price and quantity, and its add-ons as chips (picking one brings entry along). Add-ons sold only at the venue aren't listed.
 */
function DayRow({
  day,
  covered,
  qtyOf,
  maxOf,
  issueFor,
  onEntry,
  onAddon,
}: {
  day: FestivalDayPick;
  covered: boolean;
  qtyOf: (id: string) => number;
  maxOf: (i: FestivalSaleItem) => number;
  issueFor: (id: string | undefined) => string | null;
  onEntry: (q: number) => void;
  onAddon: (id: string, q: number) => void;
}) {
  const s = day.session;
  const entry = day.entry;
  const entryQty = entry ? qtyOf(entry.ticket.id) : 0;
  const addons = day.addons.filter((a) => a.reason !== "wrong_channel");
  const issues = [issueFor(entry?.ticket.id), ...addons.map((a) => issueFor(a.ticket.id))].filter((x): x is string => !!x);
  const note = !day.selectable ? (day.reason ?? "Unavailable") : day.held ? "You have entry" : covered ? "Entry with your pass" : null;
  return (
    <li className={cn("flex flex-col gap-2.5 border-b border-line px-4 py-3.5 last:border-0", !day.selectable && "opacity-60")} aria-label={dayTitle({ label: s.label, ymd: fromISO(s.startsAt).ymd })}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{formatDate(fromISO(s.startsAt).ymd)}</p>
          <p className="text-[13px] text-muted">
            {s.label} · {formatRange(s.startsAt, s.endsAt)}
            {note && <span className={cn("font-semibold", day.selectable ? "text-free" : "text-muted")}> · {note}</span>}
          </p>
        </div>
        {day.selectable && entry?.available && (
          <div className="flex flex-none flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <span className="text-right text-[17px] font-semibold tabular-nums">{formatINR(entry.price, { free: "Free" })}</span>
            <Stepper value={entryQty} max={maxOf(entry)} onChange={onEntry} label={`entry for ${s.label}`} />
          </div>
        )}
        {day.selectable && !entry?.available && !covered && !day.held && <span className="flex-none text-xs text-muted">{entry ? saleReason(entry) : "Pass holders only"}</span>}
      </div>
      {day.selectable && addons.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={`Extras for ${s.label}`}>
          {addons.map((a) => (
            <AddonChip key={a.ticket.id} item={a} qty={qtyOf(a.ticket.id)} max={maxOf(a)} onChange={(q) => onAddon(a.ticket.id, q)} day={s.label} />
          ))}
        </div>
      )}
      {issues.map((i) => (
        <Problem key={i}>{i}</Problem>
      ))}
    </li>
  );
}

/** An add-on as a chip: "+ DJ on Track ₹150" to add, then "DJ on Track ₹150  − 2 +" once added. */
function AddonChip({ item, qty, max, onChange, day }: { item: FestivalSaleItem; qty: number; max: number; onChange: (q: number) => void; day: string }) {
  const t = item.ticket;
  const price = formatINR(item.price, { free: "Free" });
  if (!item.available)
    return (
      <span className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[18px] border border-line px-3 py-1 text-[13px] text-subtle">
        {t.name} · {saleReason(item)}
      </span>
    );
  if (qty === 0)
    return (
      <button type="button" onClick={() => onChange(1)} disabled={max <= 0} className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[18px] border border-line-strong px-3 py-1 text-left text-[13px] font-semibold text-ink transition-colors hover:border-brand hover:text-brand disabled:text-subtle" aria-label={`Add ${t.name} for ${day}, ${price}`}>
        <Plus className="size-3.5 shrink-0" aria-hidden /> <span className="min-w-0">{t.name}</span> <span className="shrink-0 whitespace-nowrap font-normal text-muted">{price}</span>
      </button>
    );
  return (
    <span className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-[18px] border border-brand bg-tint py-0.5 pl-3 pr-1 text-[13px] font-semibold text-brand-ink">
      <Check className="size-3.5 shrink-0" aria-hidden /> <span className="min-w-0">{t.name}</span> <span className="shrink-0 whitespace-nowrap font-normal">{price}</span>
      <button type="button" onClick={() => onChange(qty - 1)} className="ml-1 grid size-7 shrink-0 place-items-center rounded-full hover:bg-surface" aria-label={`One less ${t.name} for ${day}`}>
        −
      </button>
      <span className="min-w-4 text-center tabular-nums" aria-live="polite">{qty}</span>
      <button type="button" onClick={() => onChange(qty + 1)} disabled={qty >= max} className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-surface disabled:opacity-40" aria-label={`One more ${t.name} for ${day}`}>
        +
      </button>
    </span>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-danger-tint px-2.5 py-1.5 text-[13px] font-semibold text-danger">
      {children}
    </p>
  );
}

/**
 * The order so far, grouped by day: every picked day with its priced lines (and what's covered
 * without paying), then the pass. Shown in the journey's summary on desktop and in the expandable
 * sheet above the bottom bar on phones.
 */
export function FestivalBreakdown({ pick, cart, className }: { pick: FestivalPick; cart: CartResult; className?: string }) {
  const days = pick.days.filter((x) => x.selected);
  const passLines = cart.lines.filter((l) => l.kind === "pass");
  if (!days.length && !passLines.length) return null;
  return (
    <div className={cn("flex flex-col gap-3.5 text-sm", className)}>
      {days.map((day) => {
        const lines = cart.lines.filter((l) => l.sessionId === day.session.id);
        return (
          <div key={day.session.id} className="flex flex-col gap-1">
            <p className="text-[11px] font-medium text-muted">{dayTitle({ label: day.session.label, ymd: fromISO(day.session.startsAt).ymd })}</p>
            <ul className="flex flex-col gap-1">
              {day.held && <BreakdownLine name="Entry" note="already booked" />}
              {!day.held && day.passCovered > 0 && <BreakdownLine name={`Entry × ${day.passCovered}`} note="with pass" />}
              {lines.map((l) => (
                <BreakdownLine key={l.ticketTypeId} name={`${l.name} × ${l.qty}`} amount={l.amount} />
              ))}
              {!day.held && day.passCovered === 0 && lines.length === 0 && <li className="text-muted">Nothing for this day yet</li>}
            </ul>
          </div>
        );
      })}
      {passLines.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-[11px] font-medium text-muted">All days</p>
          <ul className="flex flex-col gap-1">
            {passLines.map((l) => (
              <BreakdownLine key={l.ticketTypeId} name={`${l.name} × ${l.qty}`} amount={l.amount} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function BreakdownLine({ name, amount, note }: { name: string; amount?: number; note?: string }) {
  return (
    <li className="flex justify-between gap-3">
      <span className="min-w-0">{name}</span>
      {amount === undefined ? <span className="flex-none text-[13px] font-semibold text-free">{note}</span> : <span className="flex-none tabular-nums">{formatINR(amount, { free: "Free" })}</span>}
    </li>
  );
}
