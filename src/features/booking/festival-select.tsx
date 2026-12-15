"use client";

import { AnimatePresence, m } from "motion/react";
import { CalendarDays, Check, Store, Ticket, Users, X } from "lucide-react";
import type { ListingDetail } from "@/contracts";
import type { Draft } from "@/stores/booking-draft";
import { CART_UNLIMITED, type CartResult, type FestivalSaleItem, type HeldEntry } from "@/lib/festival/cart";
import { Stepper } from "@/components/ui/stepper";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatRange, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { tagKey, tagLabel } from "@/lib/discounts/engine";
import { dayTitle, saleReason, type FestivalDayPick, type FestivalPick } from "./festival-format";
import { featuredFirst } from "@/components/listing/ticket-list";

type Patch = (p: Partial<Draft>) => void;

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/**
 * The ticket picker for a multi-day event (`listing.festival.enabled`): how many people, which days
 * (any number of them), add-ons under each picked day and the season pass on top.
 *
 * It only edits the draft. The order itself (`pick`) and its price and problems (`cart`) are worked
 * out by the journey with `festivalPick` / `festivalCart`, the same maths the server runs, and
 * passed in, so the picker, the summary bar and the hold can't disagree.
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
  const selectable = pick.days.filter((x) => x.selectable);
  const selected = pick.days.filter((x) => x.selected);
  const allSelected = selectable.length > 0 && selected.length === selectable.length;
  const payers = Math.max(0, pick.people - pick.passQty);
  const heldDays = pick.days.filter((x) => x.held && !held.pass);

  // People: never fewer than the passes in the order; day entry is capped per ticket type, so allow that many payers on top.
  const entryCap = Math.min(cap, ...pick.days.filter((x) => x.entry).map((x) => x.entry!.ticket.perOrderMax));
  const maxPeople = Math.max(1, (Number.isFinite(entryCap) ? entryCap : cap) + pick.passQty);

  const setQty = (id: string, q: number) => patch({ tickets: { ...draft.tickets, [id]: q } });
  const setPass = (id: string, q: number) => {
    const tickets = { ...draft.tickets, [id]: q };
    const passes = pick.passes.reduce((s, p) => s + (tickets[p.ticket.id] ?? 0), 0);
    patch({ tickets, people: Math.max(pick.people, passes) });
  };
  const dropDay = (tickets: Record<string, number>, sessionId: string) => {
    const next = { ...tickets };
    for (const t of d.ticketTypes) if (t.sessionId === sessionId && t.kind !== "pass") delete next[t.id];
    return next;
  };
  const toggleDay = (day: FestivalDayPick) => {
    const id = day.session.id;
    if (day.selected) patch({ days: (draft.days ?? []).filter((x) => x !== id), tickets: dropDay(draft.tickets, id) });
    else patch({ days: [...(draft.days ?? []).filter((x) => x !== id), id] });
  };
  const toggleAll = () => {
    if (allSelected) patch({ days: [], tickets: selected.reduce((t, day) => dropDay(t, day.session.id), draft.tickets) });
    else patch({ days: selectable.map((x) => x.session.id) });
  };

  return (
    <div className="flex flex-col gap-6">
      {(held.pass || heldDays.length > 0) && (
        <p className="flex items-start gap-2.5 rounded-2xl bg-free-tint px-4 py-3 text-sm text-free" role="status">
          <Ticket className="mt-0.5 size-[20px] flex-none" aria-hidden />
          <span>
            <b>{held.pass ? "You already have a pass for this event." : `You already have entry for ${heldDays.map((x) => x.session.label).join(", ")}.`}</b>{" "}
            {held.pass ? "Entry is covered on every day: pick a day to add extras to it." : "Pick those days to buy add-ons only, or add other days."}
          </span>
        </p>
      )}

      {/* One card per pass product on sale (the open tier of each): a Season Pass and an Event Membership sit side by side. */}
      {pick.passes.length > 0 && (
        <div className={cn("grid gap-3", pick.passes.length > 1 && "xl:grid-cols-2")}>
          {featuredFirst(pick.passes.map((p) => ({ ...p, featured: p.ticket.featured }))).map((p) => (
            <PassCard key={p.ticket.id} item={p} days={pick.days.length} qty={qtyOf(p.ticket.id)} max={Math.max(0, Math.min(p.ticket.perOrderMax, cap, p.remaining))} onChange={(q) => setPass(p.ticket.id, q)} issue={issueFor(p.ticket.id)} dayEntryTotal={pick.days.reduce((s, x) => s + (x.entry?.available ? x.entry.price : 0), 0)} />
          ))}
        </div>
      )}

      {!held.pass && (
        <section className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface p-4" aria-labelledby="fs-people">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 flex-none place-items-center rounded-xl bg-field text-ink-2">
              <Users className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="fs-people" className="text-[18px] font-semibold leading-tight">
                How many people?
              </h2>
              <p className="mt-0.5 text-[13px] text-muted" aria-live="polite">
                {pick.passQty === 0
                  ? "Everyone gets entry for the days you pick"
                  : payers === 0
                    ? `${pick.passQty === 1 ? "Covered" : `All ${pick.passQty} covered`} by ${pick.passQty === 1 ? "the pass" : "passes"}: no day entry to pay`
                    : `${pick.passQty} with a pass · ${payers} ${payers === 1 ? "pays" : "pay"} day entry`}
              </p>
            </div>
          </div>
          <Stepper value={pick.people} min={Math.max(1, pick.passQty)} max={maxPeople} onChange={(v) => patch({ people: v })} label="people" />
        </section>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="fs-days">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="fs-days" className="text-[20px] font-semibold">
            {held.pass || (pick.passQty > 0 && payers === 0) ? "Add extras to a day" : "Pick your days"}
          </h2>
          {selectable.length > 1 && (
            <button type="button" onClick={toggleAll} aria-pressed={allSelected} className="flex min-h-9 flex-none items-center text-[13px] font-semibold text-brand">
              {allSelected ? "Clear all" : "Select all days"}
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-labelledby="fs-days">
          {pick.days.map((day) => (
            <DayChip key={day.session.id} day={day} payers={payers} passQty={pick.passQty} onToggle={() => toggleDay(day)} />
          ))}
        </div>
        {pick.passQty > 0 && payers > 0 && selected.length === 0 && (
          <p className="text-[13px] text-muted">
            {plural(payers, "person")} without a pass: pick the days {payers === 1 ? "they're" : "they are"} coming.
          </p>
        )}
      </section>

      <div className="flex flex-col gap-3">
        <AnimatePresence initial={false}>
          {selected.map((day) => (
            <m.section
              key={day.session.id}
              layout="position"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
              aria-label={dayTitle({ label: day.session.label, ymd: fromISO(day.session.startsAt).ymd })}
            >
              <DayPanel day={day} pick={pick} payers={payers} qtyOf={qtyOf} setQty={setQty} cap={cap} issueFor={issueFor} onRemove={() => toggleDay(day)} />
            </m.section>
          ))}
        </AnimatePresence>
        {selected.length === 0 && (
          <p className="flex items-center gap-3 rounded-2xl border border-dashed border-line-strong px-4 py-5 text-sm text-muted">
            <CalendarDays className="size-5 flex-none" aria-hidden />
            {pick.passQty > 0 || held.pass ? "Your pass covers entry on every day. Pick a day above to add extras for it." : "Pick one or more days above. Each day shows its entry price and the extras you can add."}
          </p>
        )}
      </div>

      {!signedIn && <p className="-mt-2 text-[13px] text-muted">Already booked for this event? Log in at the next step and we&apos;ll only charge for what you don&apos;t have yet.</p>}

      {policy && (
        <details className="border-t border-line pt-3 text-[13px] text-ink-2">
          <summary className="min-h-8 cursor-pointer font-semibold text-ink">Cancellation &amp; entry policy</summary>
          <p className="mt-1">{policy} For this event the window is counted from the first day you book, and a booking can&apos;t be cancelled once any part of it has been used.</p>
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

/**
 * A pass on sale now (the open tier of one pass product): what it costs, what it includes in plain words
 * (entry on every day, the bundled credits, the member status it gives) and how many are left at this tier.
 */
function PassCard({ item, days, qty, max, onChange, issue, dayEntryTotal }: { item: FestivalSaleItem; days: number; qty: number; max: number; onChange: (q: number) => void; issue: string | null; dayEntryTotal: number }) {
  const t = item.ticket;
  const limited = t.qty < CART_UNLIMITED;
  const admits = t.includes?.entryAllDays ?? true;
  const includes = [
    ...(admits ? [`Entry on ${days === 1 ? "the day" : `all ${days} days`}`] : []),
    ...(t.includes?.credits ?? []).map((c) => `${c.qty} × ${c.label}`),
    ...[...new Set((t.includes?.tags ?? []).map((tag) => tagLabel(tagKey(tag))))].map((tag) => (/\bmember$/i.test(tag) ? tag : `${tag} member`)),
  ];
  const saving = admits ? dayEntryTotal - item.price : 0;
  return (
    <section className={cn("overflow-hidden rounded-3xl bg-feature text-white transition-shadow", qty > 0 && "shadow-[0_0_0_3px_var(--color-brand-soft)]")} aria-labelledby={`fs-pass-${t.id}`}>
      <div className="flex flex-col gap-3 p-[20px]">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-brand-soft">{t.featured ? "Featured · " : ""}{admits && days > 1 ? `Pass · all ${days} days` : "Pass"}</p>
            <h2 id={`fs-pass-${t.id}`} className="mt-0.5 font-display text-[21px] font-medium leading-[1.15]">
              {t.name}
            </h2>
          </div>
          <p className="flex-none text-right">
            <span className="block text-[28px] font-semibold leading-none">{formatINR(item.price, { free: "Free" })}</span>
            <span className="text-xs text-feature-muted">per person</span>
          </p>
        </div>
        <ul className="flex flex-col gap-1.5 text-sm">
          {includes.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <Check className="mt-0.5 size-4 flex-none text-brand-soft" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
        {(limited || saving > 0) && (
          <p className="flex flex-wrap gap-1.5">
            {limited && <span className="rounded-md bg-spark px-2 py-0.5 text-[11px] font-semibold text-spark-ink">Only {item.remaining} left at this price</span>}
            {saving > 0 && <span className="rounded-md bg-feature-3 px-2 py-0.5 text-[11px] font-semibold text-white">Save {formatINR(saving)} on {days} days of entry</span>}
          </p>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 bg-feature-2 px-[20px] py-3">
        <p className="min-w-0 text-[13px] text-feature-muted" aria-live="polite">
          {qty > 0 ? `${plural(qty, "pass", "passes")} · ${formatINR(qty * item.price)}` : "One pass per person"}
        </p>
        <Stepper value={qty} max={max} onChange={onChange} label={t.name} />
      </div>
      {issue && <p className="bg-danger-tint px-[20px] py-2 text-[13px] font-semibold text-danger">{issue}</p>}
    </section>
  );
}

/** One day as a toggle: "Day 1 · Wed, 23 Dec · Entry ₹100", or why it can't be picked. */
function DayChip({ day, payers, passQty, onToggle }: { day: FestivalDayPick; payers: number; passQty: number; onToggle: () => void }) {
  const p = fromISO(day.session.startsAt);
  const on = day.selected;
  let price: string;
  if (!day.selectable) price = day.reason ?? "Unavailable";
  else if (day.held) price = "You have entry";
  else if (passQty > 0 && payers === 0) price = "Included with pass";
  else if (day.entry?.available) price = `Entry ${formatINR(day.entry.price, { free: "free" })}`;
  else price = "Pass holders only";
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={!day.selectable}
      onClick={onToggle}
      className={cn(
        "relative flex min-h-[84px] min-w-0 flex-col items-start justify-center gap-0.5 rounded-2xl border-[1.5px] px-3.5 py-2.5 text-left transition-[border-color,background-color,box-shadow]",
        !day.selectable ? "border-field bg-field text-subtle" : on ? "border-brand bg-tint shadow-[0_0_0_3px_var(--color-tint)]" : "border-line-strong bg-surface hover:border-ink/30",
      )}
    >
      <span className={cn("text-[11px] font-semibold", !day.selectable ? "text-subtle" : on ? "text-brand" : "text-muted")}>{day.session.label}</span>
      <span className={cn("text-[18px] font-semibold leading-tight", !day.selectable && "line-through decoration-1")}>{formatDate(p.ymd).replace(",", "")}</span>
      <span className={cn("truncate text-xs font-semibold", !day.selectable ? "text-subtle" : day.held || (passQty > 0 && payers === 0) ? "text-free" : on ? "text-brand-ink" : "text-ink-2")}>{price}</span>
      <span className={cn("absolute right-2.5 top-2.5 grid size-5 place-items-center rounded-full border-[1.5px] transition-colors", on ? "border-brand bg-brand text-on-brand" : "border-line-strong bg-surface text-transparent", !day.selectable && "hidden")} aria-hidden>
        <Check className="size-3" strokeWidth={3} />
      </span>
    </button>
  );
}

/** A picked day opened up: its entry (included automatically) and its add-ons. */
function DayPanel({
  day,
  pick,
  payers,
  qtyOf,
  setQty,
  cap,
  issueFor,
  onRemove,
}: {
  day: FestivalDayPick;
  pick: FestivalPick;
  payers: number;
  qtyOf: (id: string) => number;
  setQty: (id: string, q: number) => void;
  cap: number;
  issueFor: (id: string | undefined) => string | null;
  onRemove: () => void;
}) {
  const s = day.session;
  const entry = day.entry;
  const entryOpen = !!entry?.available;
  const entryIssue = issueFor(entry?.ticket.id);
  const maxOf = (i: FestivalSaleItem) => Math.max(0, Math.min(i.ticket.perOrderMax, cap, i.remaining));
  return (
    <div className="rounded-[20px] border border-line bg-surface">
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h3 className="truncate text-[18px] font-semibold leading-tight">
            {s.label} <span className="font-sans text-sm font-medium text-muted">· {formatDate(fromISO(s.startsAt).ymd)}</span>
          </h3>
          <p className="text-xs text-muted">{formatRange(s.startsAt, s.endsAt)}</p>
        </div>
        <button type="button" onClick={onRemove} className="-mr-1.5 grid size-9 flex-none place-items-center rounded-full text-muted hover:bg-field hover:text-ink" aria-label={`Remove ${s.label}`}>
          <X className="size-[20px]" />
        </button>
      </header>

      <ul className="flex flex-col divide-y divide-line">
        {/* Entry: part of the day, not something to add. */}
        <li className="flex flex-col gap-1.5 px-4 py-3.5">
          {day.held ? (
            <>
              <Row title="Entry" note="You already have entry for this day" tone="free" value="Booked" />
              {entryOpen && (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <p className="min-w-0 text-[13px] text-muted">
                    Bringing someone else? Extra entry is {formatINR(entry!.price, { free: "free" })} each.
                  </p>
                  <Stepper value={qtyOf(entry!.ticket.id)} max={maxOf(entry!)} onChange={(v) => setQty(entry!.ticket.id, v)} label={`extra entry for ${s.label}`} />
                </div>
              )}
            </>
          ) : (
            <>
              {day.passCovered > 0 && <Row title={`Entry × ${day.passCovered}`} note="Included with pass" tone="free" value={formatINR(0, { free: "₹0" })} />}
              {payers > 0 &&
                (entryOpen ? (
                  <Row title={`Entry × ${day.entryQty}`} note={`${formatINR(entry!.price, { free: "Free" })} per person${pick.passQty > 0 ? " without a pass" : ""}`} value={formatINR(day.entryQty * entry!.price, { free: "Free" })} />
                ) : (
                  <Row title="Entry" note={`${entry ? saleReason(entry) ?? "Not available" : "Sold at the venue"} for this day: only pass holders are covered`} tone="warn" value="-" />
                ))}
            </>
          )}
          {entryIssue && <Problem>{entryIssue}</Problem>}
        </li>

        {day.addons.map((a) => {
          const t = a.ticket;
          const q = qtyOf(t.id);
          const max = maxOf(a);
          const issue = issueFor(t.id);
          const everyone = pick.people > 1 && a.available && q !== pick.people && max >= pick.people;
          const few = a.available && t.qty < CART_UNLIMITED && a.remaining <= 10;
          return (
            <li key={t.id} className={cn("flex flex-col gap-1.5 px-4 py-3.5", q > 0 && "bg-tint/40")}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className={cn("font-semibold", !a.available && "text-subtle")}>
                    {t.name}
                    {few && <span className="ml-1.5 rounded-md bg-urgent-tint px-[8px] py-0.5 align-middle text-[11px] font-semibold text-urgent">Only {a.remaining} left</span>}
                  </p>
                  {t.description && <p className="text-[13px] text-muted">{t.description}</p>}
                  <p className={cn("mt-0.5 text-sm font-semibold", !a.available && "text-subtle")}>
                    {formatINR(a.price, { free: "Free" })}
                    <span className="font-normal text-muted"> each{q > 1 ? ` · ${formatINR(q * a.price)}` : ""}</span>
                  </p>
                </div>
                {a.available ? (
                  <Stepper value={q} max={max} onChange={(v) => setQty(t.id, v)} label={`${t.name}, ${s.label}`} />
                ) : (
                  <span className="flex flex-none items-center gap-1.5 text-xs font-medium text-muted">
                    {a.reason === "wrong_channel" && <Store className="size-3.5" aria-hidden />}
                    {a.reason === "wrong_channel" ? "Buy at the venue" : saleReason(a)}
                  </span>
                )}
              </div>
              {everyone && (
                <button type="button" onClick={() => setQty(t.id, pick.people)} className="-my-1 flex min-h-9 items-center self-start text-[13px] font-semibold text-brand">
                  {q === 0 ? `Add for all ${pick.people}` : `Make it ${pick.people}, one each`}
                </button>
              )}
              {issue && <Problem>{issue}</Problem>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Row({ title, note, value, tone }: { title: string; note: string; value: string; tone?: "free" | "warn" }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className={cn("text-[13px]", tone === "free" ? "font-semibold text-free" : tone === "warn" ? "font-semibold text-warn" : "text-muted")}>{note}</p>
      </div>
      <span className={cn("flex-none text-sm font-semibold tabular-nums", tone === "free" && "text-free")}>{value}</span>
    </div>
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
