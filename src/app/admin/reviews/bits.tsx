"use client";

import { Select } from "@/components/ui/select";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { REVIEW_TARGET_KINDS, REVIEW_TARGET_LABEL, type ReviewTargetKind } from "@/contracts";
import type { ReviewTargetInfo } from "@/services/reviews-admin";
import { api } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const field = "h-11 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 text-sm outline-none focus:border-brand";
export const label = "flex flex-col gap-1 text-[13px] font-semibold";

export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("inline-flex", className)} aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("size-3.5", n <= Math.round(value) ? "fill-brand text-brand" : "text-line-strong")} aria-hidden />
      ))}
    </span>
  );
}

/** 1–5 star input. */
export function StarInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <span className="inline-flex gap-0.5" role="radiogroup" aria-label="Stars">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n === 1 ? "" : "s"}`} onClick={() => onChange(n)} className="p-0.5">
          <Star className={cn("size-6", n <= value ? "fill-brand text-brand" : "text-line-strong")} aria-hidden />
        </button>
      ))}
    </span>
  );
}

/** Search venues, events, brands and places to attach a review or rating source to. */
export function TargetPicker({ value, onPick }: { value: ReviewTargetInfo | null; onPick: (t: ReviewTargetInfo | null) => void }) {
  const [kind, setKind] = useState<ReviewTargetKind | "">("");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const results = useQuery({
    queryKey: ["admin", "review-targets", kind, debounced],
    queryFn: ({ signal }) => api<{ targets: ReviewTargetInfo[] }>(`/api/admin/reviews/targets?q=${encodeURIComponent(debounced)}${kind ? `&kind=${kind}` : ""}`, { signal }).then((r) => r.targets),
    enabled: debounced.length >= 2,
  });

  if (value)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-field/60 px-3 py-2 text-sm">
        <span className="min-w-0 flex-1">
          <span className="mr-1.5 rounded-full bg-surface px-1.5 py-px text-[11px] font-medium text-muted">{REVIEW_TARGET_LABEL[value.kind]}</span>
          <b>{value.name}</b>
          {value.sub && <span className="block text-xs text-muted">{value.sub}</span>}
        </span>
        <Button type="button" size="sm" variant="ghost" onClick={() => onPick(null)}>
          Change
        </Button>
      </div>
    );

  const items = results.data ?? [];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Select value={kind} onChange={(val) => setKind(val as ReviewTargetKind | "")} className={cn(field, "w-auto")} aria-label="Kind">
          <option value="">Anything</option>
          {REVIEW_TARGET_KINDS.map((k) => (
            <option key={k} value={k}>
              {REVIEW_TARGET_LABEL[k]}
            </option>
          ))}
        </Select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" className={field} aria-label="Search venues, events, brands and places" />
      </div>
      {debounced.length >= 2 && !results.isLoading && items.length === 0 && <p className="text-sm text-muted">Nothing matches.</p>}
      {items.length > 0 && (
        <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {items.map((t) => (
            <li key={`${t.kind}:${t.id}`}>
              <button type="button" onClick={() => onPick(t)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-field">
                <span className="rounded-full bg-field px-1.5 py-px text-[11px] font-medium text-muted">{REVIEW_TARGET_LABEL[t.kind]}</span>
                <span className="min-w-0 flex-1">
                  <b>{t.name}</b>
                  {t.sub && <span className="block truncate text-xs text-muted">{t.sub}</span>}
                </span>
                {t.rating != null && <span className="text-xs text-muted">★ {t.rating.toFixed(1)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
