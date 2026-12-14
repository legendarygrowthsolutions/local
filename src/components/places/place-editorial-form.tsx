"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import type { PlaceEditorial } from "@/contracts";
import { api } from "@/lib/api/client";
import { PLACE_TYPES } from "@/lib/places";
import type { AdminPickRef, AdminPlaceRow } from "@/services/places-admin";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Admin editor for a place page's optional editorial content (PlaceEditorialSchema): curated
 * recommendations, must-try items, general notes and testimonials. Every section can stay empty.
 * Photos live in the place's details form.
 */

const input = "h-11 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 text-sm outline-none focus:border-brand";
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

type MustTry = { name: string; note: string };
type Testimonial = { quote: string; author: string; context: string };

export function PlaceEditorialForm({ row, saving, onSave, onCancel }: {
  row: AdminPlaceRow;
  saving?: boolean;
  onSave: (editorial: PlaceEditorial | null) => void;
  onCancel?: () => void;
}) {
  const e = row.place.editorial;
  const [picks, setPicks] = useState<AdminPickRef[]>(row.picks);
  const [picksNote, setPicksNote] = useState(e?.picksNote ?? "");
  const [mustTry, setMustTry] = useState<MustTry[]>((e?.mustTry ?? []).map((m) => ({ name: m.name, note: m.note ?? "" })));
  const [notes, setNotes] = useState(e?.notes ?? "");
  const [testimonials, setTestimonials] = useState<Testimonial[]>((e?.testimonials ?? []).map((t) => ({ quote: t.quote, author: t.author, context: t.context ?? "" })));

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const out: PlaceEditorial = {
      picks: picks.map((p) => p.id),
      picksNote: orNull(picksNote),
      mustTry: mustTry.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), note: orNull(m.note) })),
      notes: orNull(notes),
      testimonials: testimonials.filter((t) => t.quote.trim() && t.author.trim()).map((t) => ({ quote: t.quote.trim(), author: t.author.trim(), context: orNull(t.context) })),
    };
    const empty = !out.picks.length && !out.mustTry.length && !out.notes && !out.testimonials.length && !out.picksNote;
    onSave(empty ? null : out);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <p className="text-sm text-muted">Everything here is optional. The page shows only the sections you fill in.</p>

      <Block title="Must try" hint="Dishes, drinks or things to do. Up to 12.">
        {mustTry.map((m, i) => (
          <div key={i} className="flex items-start gap-2">
            <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_1.4fr]">
              <input className={input} value={m.name} maxLength={80} placeholder="Butter chicken" aria-label="Name" onChange={(ev) => setMustTry((l) => l.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} />
              <input className={input} value={m.note} maxLength={200} placeholder="Optional note, e.g. ask for it less spicy" aria-label="Note" onChange={(ev) => setMustTry((l) => l.map((x, j) => (j === i ? { ...x, note: ev.target.value } : x)))} />
            </div>
            <Move i={i} n={mustTry.length} onMove={(a, b) => setMustTry((l) => swap(l, a, b))} />
            <RemoveBtn onClick={() => setMustTry((l) => l.filter((_, j) => j !== i))} />
          </div>
        ))}
        {mustTry.length < 12 && <AddBtn onClick={() => setMustTry((l) => [...l, { name: "", note: "" }])}>Add item</AddBtn>}
      </Block>

      <Block title="Notes" hint="Tips, what it's like, when to go. Plain text; a blank line starts a new paragraph.">
        <textarea className={cn(input, "h-32 py-2")} value={notes} maxLength={3000} onChange={(ev) => setNotes(ev.target.value)} />
      </Block>

      <Block title="Testimonials" hint="Quotes from guests or people you spoke to. Only add real quotes, with who said them. Up to 8.">
        {testimonials.map((t, i) => (
          <div key={i} className="flex items-start gap-2 rounded-xl border border-line p-3">
            <div className="flex flex-1 flex-col gap-2">
              <textarea className={cn(input, "h-20 py-2")} value={t.quote} maxLength={600} placeholder="The quote" aria-label="Quote" onChange={(ev) => setTestimonials((l) => l.map((x, j) => (j === i ? { ...x, quote: ev.target.value } : x)))} />
              <div className="grid gap-2 sm:grid-cols-2">
                <input className={input} value={t.author} maxLength={80} placeholder="Who said it" aria-label="Author" onChange={(ev) => setTestimonials((l) => l.map((x, j) => (j === i ? { ...x, author: ev.target.value } : x)))} />
                <input className={input} value={t.context} maxLength={80} placeholder="Optional, e.g. Regular since 2019" aria-label="Context" onChange={(ev) => setTestimonials((l) => l.map((x, j) => (j === i ? { ...x, context: ev.target.value } : x)))} />
              </div>
            </div>
            <Move i={i} n={testimonials.length} onMove={(a, b) => setTestimonials((l) => swap(l, a, b))} />
            <RemoveBtn onClick={() => setTestimonials((l) => l.filter((_, j) => j !== i))} />
          </div>
        ))}
        {testimonials.length < 8 && <AddBtn onClick={() => setTestimonials((l) => [...l, { quote: "", author: "", context: "" }])}>Add testimonial</AddBtn>}
      </Block>

      <Block title="Recommended places" hint="Hand-picked places to show on this page, in this order. Shown above the automatic nearby list. Up to 12.">
        <input className={input} value={picksNote} maxLength={200} placeholder="Optional intro, e.g. Our favourites for a late dinner nearby" onChange={(ev) => setPicksNote(ev.target.value)} />
        {picks.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {picks.map((p, i) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <b>{p.name}</b> <span className="text-muted">{[p.type, p.area, p.city].filter(Boolean).join(" · ")}</span>
                </span>
                <Move i={i} n={picks.length} onMove={(a, b) => setPicks((l) => swap(l, a, b))} />
                <RemoveBtn onClick={() => setPicks((l) => l.filter((x) => x.id !== p.id))} />
              </li>
            ))}
          </ul>
        )}
        {picks.length < 12 && <PlacePicker citySlug={row.city.slug} exclude={new Set([row.place.id, ...picks.map((p) => p.id)])} onPick={(p) => setPicks((l) => [...l, p])} />}
      </Block>

      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}

function swap<T>(l: T[], a: number, b: number): T[] {
  if (b < 0 || b >= l.length) return l;
  const out = [...l];
  [out[a], out[b]] = [out[b], out[a]];
  return out;
}

function Block({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-semibold">{title}</legend>
      <p className="-mt-1 text-xs text-muted">{hint}</p>
      {children}
    </fieldset>
  );
}

function AddBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 self-start text-sm font-semibold text-brand hover:underline">
      <Plus className="size-4" /> {children}
    </button>
  );
}

function RemoveBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="Remove" onClick={onClick} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-field hover:text-ink">
      <Trash2 className="size-4" />
    </button>
  );
}

function Move({ i, n, onMove }: { i: number; n: number; onMove: (a: number, b: number) => void }) {
  if (n < 2) return null;
  return (
    <span className="flex shrink-0 flex-col">
      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => onMove(i, i - 1)} className="grid size-5 place-items-center text-muted hover:text-ink disabled:opacity-30">
        <ArrowUp className="size-3.5" />
      </button>
      <button type="button" aria-label="Move down" disabled={i === n - 1} onClick={() => onMove(i, i + 1)} className="grid size-5 place-items-center text-muted hover:text-ink disabled:opacity-30">
        <ArrowDown className="size-3.5" />
      </button>
    </span>
  );
}

/** Search the admin places index (this city by default) and pick one. */
function PlacePicker({ citySlug, exclude, onPick }: { citySlug: string; exclude: Set<string>; onPick: (p: AdminPickRef) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [anyCity, setAnyCity] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const results = useQuery({
    queryKey: ["admin", "places", "pick", debounced, anyCity ? "" : citySlug],
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams({ q: debounced });
      if (!anyCity) qs.set("city", citySlug);
      return api<{ rows: AdminPlaceRow[] }>(`/api/admin/places?${qs}`, { signal }).then((r) => r.rows);
    },
    enabled: debounced.length >= 2,
  });
  const items = (results.data ?? []).filter((r) => !exclude.has(r.place.id) && r.place.status !== "hidden").slice(0, 8);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search places to recommend" className={input} />
          {q && (
            <button type="button" aria-label="Clear" onClick={() => setQ("")} className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center text-muted">
              <X className="size-4" />
            </button>
          )}
        </div>
        <label className="flex shrink-0 items-center gap-1.5 text-xs">
          <input type="checkbox" checked={anyCity} onChange={(ev) => setAnyCity(ev.target.checked)} className="accent-brand" /> Any city
        </label>
      </div>
      {debounced.length >= 2 && !results.isLoading && items.length === 0 && <p className="text-sm text-muted">No places match.</p>}
      {items.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {items.map((r) => (
            <li key={r.place.id}>
              <button
                type="button"
                onClick={() => {
                  onPick({ id: r.place.id, name: r.place.name, type: PLACE_TYPES[r.place.type]?.label ?? r.place.type, city: r.city.name, area: r.area });
                  setQ("");
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-field"
              >
                <span className="min-w-0 flex-1">
                  <b>{r.place.name}</b> <span className="text-muted">{[PLACE_TYPES[r.place.type]?.label, r.area, r.city.name].filter(Boolean).join(" · ")}</span>
                </span>
                <Plus className="size-4 text-brand" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
