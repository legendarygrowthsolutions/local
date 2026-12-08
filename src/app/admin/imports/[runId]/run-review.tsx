"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api/client";
import type { ApplyResult, MissingRow, Review, VenueRow } from "@/services/importers/khelomore/sync";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const card = "rounded-2xl border border-[#e6e6e1] bg-surface";
const chip = "rounded-full px-2 py-0.5 text-[11px] font-bold";

function toggle<T>(set: Set<T>, v: T, on: boolean) {
  const next = new Set(set);
  if (on) next.add(v);
  else next.delete(v);
  return next;
}

function Section({ title, sub, count, children, open = true }: { title: string; sub: string; count: number; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open && count > 0} className={cn(card, "group")}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4">
        <h2 className="font-display text-lg font-bold">
          {title} <span className="text-muted">· {count}</span>
        </h2>
        <span className="ml-auto text-xs text-muted group-open:hidden">Show</span>
      </summary>
      <p className="-mt-2 px-5 pb-3 text-sm text-muted">{sub}</p>
      {count > 0 ? <ul className="flex flex-col border-t border-line">{children}</ul> : <p className="border-t border-line px-5 py-4 text-sm text-muted">None.</p>}
    </details>
  );
}

function VenueLine({
  row,
  checked,
  onCheck,
  allow,
  onAllow,
  selectable,
}: {
  row: VenueRow;
  checked: boolean;
  onCheck: (v: boolean) => void;
  allow: boolean;
  onAllow: (v: boolean) => void;
  selectable: boolean;
}) {
  return (
    <li className="flex gap-3 border-b border-line px-5 py-3 last:border-0">
      {selectable && <input type="checkbox" className="mt-1 size-4 accent-brand" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Apply ${row.name}`} />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {row.name}
          <span className="text-xs font-normal text-muted">
            {row.area ?? "no area"} · {row.courts} {row.courts === 1 ? "court" : "courts"} · {row.price} · KheloMore #{row.sourceId}
          </span>
          {row.protected && <span className={cn(chip, "bg-warn-tint text-warn")}>Claimed: {row.hostName}</span>}
          {row.status === "draft" && <span className={cn(chip, "bg-[#efefea] text-muted")}>paused</span>}
          {row.fetchErrors.length > 0 && <span className={cn(chip, "bg-danger-tint text-danger")}>incomplete fetch</span>}
        </p>
        {row.changes.length > 0 && (
          <ul className="flex flex-col gap-0.5 text-[13px]">
            {row.changes.map((c, i) => (
              <li key={i}>• {c.label}</li>
            ))}
          </ul>
        )}
        {row.ignored.length > 0 && <p className="text-xs text-muted">Not applied (claimed host): {row.ignored.map((c) => c.label).join("; ")}</p>}
        {row.notes.length > 0 && <p className="text-xs text-muted">{row.notes.join(" · ")}</p>}
        {row.fetchErrors.length > 0 && <p className="text-xs text-danger">Failed requests: {row.fetchErrors.join(" · ")}</p>}
        {selectable && row.protected && (
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" className="size-3.5 accent-brand" checked={allow} onChange={(e) => onAllow(e.target.checked)} />
            Update courts & prices anyway (the host&apos;s own text, photos and status are never changed)
          </label>
        )}
      </div>
    </li>
  );
}

export function RunReview({ review }: { review: Review }) {
  const router = useRouter();
  const actionable = useMemo(() => [...review.new, ...review.changed], [review]);
  const [venues, setVenues] = useState(() => new Set(actionable.filter((r) => r.defaultSelected).map((r) => r.sourceId)));
  const [allow, setAllow] = useState(() => new Set<number>());
  const [pause, setPause] = useState(() => new Set<string>());
  const [events, setEvents] = useState(() => new Set<number>());
  const [result, setResult] = useState<ApplyResult | null>(null);

  const apply = useMutation({
    mutationFn: () =>
      api<{ result: ApplyResult }>(`/api/admin/imports/${review.run.id}/apply`, {
        body: { venues: [...venues], allowProtected: [...allow].filter((id) => venues.has(id)), pause: [...pause], events: [...events] },
      }),
    onSuccess: ({ result }) => {
      setResult(result);
      toast.success(`Applied: ${result.created.length} new, ${result.updated.length} updated, ${result.paused.length} paused${result.events.length ? `, ${result.events.length} tournaments` : ""}`);
      setVenues(new Set());
      setAllow(new Set());
      setPause(new Set());
      setEvents(new Set());
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const total = venues.size + pause.size + events.size;
  const line = (row: VenueRow) => (
    <VenueLine
      key={row.venueId}
      row={row}
      selectable
      checked={venues.has(row.sourceId)}
      onCheck={(v) => setVenues((s) => toggle(s, row.sourceId, v))}
      allow={allow.has(row.sourceId)}
      onAllow={(v) => {
        setAllow((s) => toggle(s, row.sourceId, v));
        if (v) setVenues((s) => toggle(s, row.sourceId, true));
      }}
    />
  );
  const missingLine = (m: MissingRow) => (
    <li key={m.venueId} className="flex gap-3 border-b border-line px-5 py-3 last:border-0">
      <input type="checkbox" className="mt-1 size-4 accent-brand" disabled={m.paused} checked={pause.has(m.venueId)} onChange={(e) => setPause((s) => toggle(s, m.venueId, e.target.checked))} aria-label={`Pause ${m.name}`} />
      <div className="flex flex-col gap-0.5">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {m.name}
          <span className="text-xs font-normal text-muted">
            {m.status} · {m.venueId}
          </span>
          {m.paused && <span className={cn(chip, "bg-[#efefea] text-muted")}>already paused</span>}
          {m.protected && <span className={cn(chip, "bg-warn-tint text-warn")}>Claimed: {m.hostName}</span>}
        </p>
        <p className="text-[13px] text-muted">{m.reason}</p>
      </div>
    </li>
  );

  return (
    <div className="flex flex-col gap-4 pb-24">
      <div className="flex flex-wrap gap-2 text-sm">
        {(
          [
            ["New", review.counts.new],
            ["Changed", review.counts.changed],
            ["Unchanged", review.counts.unchanged],
            ["Missing at source", review.counts.missing],
            ["Dropped by rules", review.counts.dropped],
            ["Failed requests", review.counts.failures],
          ] as const
        ).map(([k, v]) => (
          <span key={k} className={cn(card, "px-3 py-1.5")}>
            {k} <b>{v}</b>
          </span>
        ))}
      </div>
      {review.failures.length > 0 && <p className={cn(card, "px-5 py-3 text-sm text-danger")}>Some requests failed: {review.failures.slice(0, 5).join(" · ")}{review.failures.length > 5 ? ` (+${review.failures.length - 5} more)` : ""}</p>}

      <Section title="New venues" sub="On KheloMore, not in our database. Applying creates the host (if needed), venue, courts, slot rules and a Sports place page." count={review.new.length}>
        {review.new.map(line)}
      </Section>
      <Section
        title="Changed"
        sub="Courts added or removed, opening hours, base/peak prices, booking rules, address or map pin, photos, details, a missing place page. Claimed hosts are left alone unless you tick “update courts & prices”."
        count={review.changed.length}
      >
        {review.changed.map(line)}
      </Section>
      <Section title="Missing at source" sub="Imported from KheloMore earlier but not in this fetch. Tick to pause: the venue goes to draft and its place is hidden. Nothing is deleted." count={review.missing.length}>
        {review.missing.map(missingLine)}
      </Section>
      <Section title="Dropped by rules" sub="On KheloMore, but nothing we can book (no court of a sport we list, or no slots and no listed price)." count={review.dropped.length} open={false}>
        {review.dropped.map((d) => (
          <li key={d.sourceId} className="border-b border-line px-5 py-3 last:border-0">
            <p className="font-semibold">
              {d.name} <span className="text-xs font-normal text-muted">KheloMore #{d.sourceId}{d.inDb ? " · in our database (see Missing at source)" : ""}</span>
            </p>
            <p className="text-[13px] text-muted">{d.reasons.join(" · ")}</p>
          </li>
        ))}
      </Section>
      <Section title="Tournaments" sub="KheloMore events in this city. Import one as a Competitions → Tournaments listing (book on KheloMore). Already-imported ones aren't changed." count={review.events.length}>
        {review.events.map((e) => (
          <li key={e.sourceId} className="flex gap-3 border-b border-line px-5 py-3 last:border-0">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-brand"
              disabled={e.state !== "new"}
              checked={events.has(e.sourceId)}
              onChange={(ev) => setEvents((s) => toggle(s, e.sourceId, ev.target.checked))}
              aria-label={`Import ${e.name} as a listing`}
            />
            <div>
              <p className="font-semibold">
                {e.name}{" "}
                <span className="text-xs font-normal text-muted">
                  {e.state === "imported" ? "already imported" : e.state === "skipped" ? `skipped: ${e.reason}` : "import as listing"}
                  {e.startsAt ? ` · ${e.startsAt.slice(0, 10)}` : ""}
                  {e.venueName ? ` · ${e.venueName}` : ""}
                </span>
              </p>
            </div>
          </li>
        ))}
      </Section>
      <Section title="Unchanged" sub="Already match what KheloMore lists." count={review.unchanged.length} open={false}>
        {review.unchanged.map((row) => (
          <VenueLine key={row.venueId} row={row} selectable={false} checked={false} onCheck={() => {}} allow={false} onAllow={() => {}} />
        ))}
      </Section>

      {result && (
        <div className={cn(card, "flex flex-col gap-1 p-5 text-sm")}>
          <p className="font-semibold">Last apply</p>
          <p>
            {result.created.length} created · {result.updated.length} updated · {result.paused.length} paused · {result.events.length} tournaments
          </p>
          {result.skipped.length > 0 && <p className="text-muted">Skipped: {result.skipped.map((s) => `${s.id} (${s.reason})`).join("; ")}</p>}
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:left-[250px]">
        <div className="mx-auto flex max-w-[1400px] items-center gap-3">
          <p className="text-sm text-muted">
            {venues.size} venues · {pause.size} to pause · {events.size} tournaments selected
          </p>
          <Button className="ml-auto" disabled={!total} loading={apply.isPending} onClick={() => apply.mutate()}>
            Apply {total || ""} {total === 1 ? "row" : "rows"}
          </Button>
        </div>
      </div>
    </div>
  );
}
