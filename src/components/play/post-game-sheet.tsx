"use client";

import { useState } from "react";
import { PLAY_LIMITS, splitBill, type CreatePlaySession, type PlayVenueView } from "@/contracts";
import { courtCost } from "@/lib/play-cost";
import { formatINR } from "@/lib/pricing";
import { addDays, dateStripParts, formatMins, istParts, toISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Combobox } from "@/components/ui/combobox";
import { Sheet } from "@/components/ui/sheet";
import { Stepper } from "@/components/ui/stepper";
import { formatKm } from "./use-near-me";

const field = "h-12 w-full rounded-xl border border-line-strong bg-surface px-3.5 text-[15px] outline-none transition-[border-color,box-shadow] focus:border-brand focus:shadow-[0_0_0_3px_var(--color-tint)]";
const label = "mb-1.5 block text-[13px] font-semibold";
const DURATIONS = [60, 90, 120];
const FIRST_MINS = 5 * 60;
const LAST_MINS = 23 * 60 + 30;

export type PostGameInput = Omit<CreatePlaySession, "city" | "sport">;

/** "Post a game": where, when and how many players you need. The court's cost comes from the venue's own rates. */
export function PostGameSheet({
  open,
  onOpenChange,
  sportName,
  venues,
  venueId,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sportName: string;
  /** Nearest first when we know where the player is. */
  venues: (PlayVenueView & { km: number | null })[];
  /** Preselected venue (posting from the venue list). */
  venueId?: string;
  busy: boolean;
  onSubmit: (input: PostGameInput) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Post a game" description={`Tell other ${sportName.toLowerCase()} players where and when.`}>
      {/* Mounted per opening, so the form starts fresh and "now" is the moment it opened. */}
      {open && <Form venues={venues} venueId={venueId} busy={busy} onSubmit={onSubmit} />}
    </Sheet>
  );
}

function Form({ venues, venueId, busy, onSubmit }: { venues: (PlayVenueView & { km: number | null })[]; venueId?: string; busy: boolean; onSubmit: (input: PostGameInput) => void }) {
  const [now] = useState(() => istParts());
  // The first start worth offering: at least half an hour from now, on the half hour.
  const soonest = Math.ceil((now.mins + 30) / 30) * 30;
  const firstDay = soonest > LAST_MINS ? addDays(now.ymd, 1) : now.ymd;
  const days = Array.from({ length: 7 }, (_, i) => addDays(firstDay, i));

  const [venue, setVenue] = useState(venueId ?? venues[0]?.id ?? "");
  const [day, setDay] = useState(firstDay);
  const [mins, setMins] = useState(() => (firstDay === now.ymd ? Math.max(soonest, Math.min(18 * 60, LAST_MINS)) : 18 * 60));
  const [duration, setDuration] = useState(60);
  const [spots, setSpots] = useState(3);
  const [note, setNote] = useState("");

  const times: number[] = [];
  for (let t = day === now.ymd ? Math.max(FIRST_MINS, soonest) : FIRST_MINS; t <= LAST_MINS; t += 30) times.push(t);
  const start = times.includes(mins) ? mins : times[0];
  const rate = venues.find((v) => v.id === venue)?.rate ?? null;
  const cost = rate && start != null ? courtCost(rate, toISO(day, start), duration) : null;

  return (
    <form
      className="flex flex-col gap-5 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!venue || start == null) return;
        onSubmit({ venueId: venue, startsAt: toISO(day, start), durationMins: duration, spots, note: note.trim() || null });
      }}
    >
      <div>
        <label htmlFor="play-venue" className={label}>
          Venue
        </label>
        <Combobox
          id="play-venue"
          label="Venue"
          searchable
          searchPlaceholder="Search venues or areas"
          emptyText="No venue matches that"
          placeholder="Choose a venue"
          value={venue}
          onChange={setVenue}
          options={venues.map((v) => ({ value: v.id, label: v.name, hint: v.area, meta: v.km != null ? formatKm(v.km) : v.rate ? `${formatINR(v.rate.priceBase)}/hr` : undefined }))}
        />
      </div>

      <div>
        <span className={label}>Day</span>
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5" role="radiogroup" aria-label="Day">
          {days.map((d, i) => {
            const p = dateStripParts(d);
            const on = d === day;
            return (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setDay(d)}
                className={cn("flex h-[60px] w-[60px] flex-none flex-col items-center justify-center rounded-2xl border text-center transition-colors", on ? "border-brand bg-brand text-on-brand" : "border-line-strong bg-surface hover:border-ink/30")}
              >
                <span className={cn("text-[11px] font-semibold", on ? "text-on-brand/85" : "text-muted")}>{d === now.ymd ? "Today" : i === (firstDay === now.ymd ? 1 : 0) ? "Tmrw" : p.weekday}</span>
                <span className="text-[18px] font-semibold leading-none">{p.day}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="play-time" className={label}>
            Starts
          </label>
          <Combobox id="play-time" label="Start time" value={start == null ? "" : String(start)} onChange={(v) => setMins(Number(v))} options={times.map((t) => ({ value: String(t), label: formatMins(t) }))} />
        </div>
        <div>
          <span className={label}>For</span>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Length">
            {DURATIONS.map((d) => (
              <Chip key={d} role="radio" aria-pressed={undefined} aria-checked={d === duration} active={d === duration} onClick={() => setDuration(d)} className="h-12 flex-1 justify-center rounded-xl px-0">
                {d === 60 ? "1 hr" : d === 90 ? "1.5 hr" : "2 hr"}
              </Chip>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-[15px] font-semibold">Spots available</p>
          <p className="text-[13px] text-muted">Players you need, besides you</p>
        </div>
        <Stepper value={spots} min={1} max={PLAY_LIMITS.maxSpots} onChange={setSpots} label="spot" />
      </div>

      {cost && (
        <div className="flex items-center justify-between gap-4 rounded-2xl bg-field px-4 py-3.5">
          <div>
            <p className="text-[15px] font-semibold">{formatINR(splitBill(cost.total, spots + 1))} each</p>
            <p className="text-[13px] text-muted">when all {spots + 1} of you play</p>
          </div>
          <p className="text-right text-[13px] text-muted">
            Court {formatINR(cost.perHour)}/hr
            <br />
            {formatINR(cost.total)} for {duration === 60 ? "1 hr" : duration === 90 ? "1.5 hr" : "2 hr"}
          </p>
        </div>
      )}

      <div>
        <label htmlFor="play-note" className={label}>
          Anything to add? <span className="font-normal text-muted">(optional)</span>
        </label>
        <input id="play-note" className={field} maxLength={PLAY_LIMITS.noteMax} placeholder="e.g. Doubles, intermediate level, bring your own racket" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>

      <div className="flex flex-col gap-2 pb-1">
        <Button type="submit" size="lg" block loading={busy} disabled={!venue || start == null}>
          Post game
        </Button>
        <p className="text-center text-xs text-muted">Players who join see your number, and you see theirs.</p>
      </div>
    </form>
  );
}
