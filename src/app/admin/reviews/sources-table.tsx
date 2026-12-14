"use client";

import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useState } from "react";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { REVIEW_SOURCE_LABEL, REVIEW_SOURCES, REVIEW_TARGET_LABEL, type RatingSummary, type RatingSummaryInput, type ReviewSource } from "@/contracts";
import type { ReviewTargetInfo } from "@/services/reviews-admin";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { field, label, Stars, TargetPicker } from "./bits";

type Row = { summary: RatingSummary; target: ReviewTargetInfo | null };
type Key = Pick<RatingSummary, "targetKind" | "targetId"> & { source: Exclude<ReviewSource, "internal"> };

const EXTERNAL = REVIEW_SOURCES.filter((s): s is Exclude<ReviewSource, "internal"> => s !== "internal");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function SourcesTable({ rows }: { rows: Row[] }) {
  const [editing, setEditing] = useState<Row | null>(null);
  const remove = useAdminAction<Key>((v) => ({ url: "/api/admin/ratings/remove", body: v }), { success: "Removed" });
  const put = useAdminAction<RatingSummaryInput>((v) => ({ url: "/api/admin/ratings", method: "PUT", body: v }), { success: "Saved" });

  return (
    <>
      <section className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              {["About", "Source", "Rating", "Blended rating", "Updated", ""].map((h, i) => (
                <th key={i} className="border-b border-line px-3 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const s = row.summary;
              const internal = s.source === "internal";
              return (
                <tr key={`${s.targetKind}:${s.targetId}:${s.source}`} className="border-b border-line align-top last:border-0">
                  <td className="max-w-[18rem] px-3 py-3">
                    <span className="mr-1.5 rounded-full bg-field px-1.5 py-px text-[11px] font-medium text-muted">{REVIEW_TARGET_LABEL[s.targetKind]}</span>
                    {row.target ? (
                      <>
                        <Link href={`/admin/reviews?tab=sources&kind=${s.targetKind}&target=${encodeURIComponent(s.targetId)}`} className="font-semibold hover:underline">
                          {row.target.name}
                        </Link>
                        <span className="block text-xs text-muted">{row.target.sub}</span>
                      </>
                    ) : (
                      <span className="font-mono text-xs text-danger">{s.targetId} (missing)</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <b className="block">{REVIEW_SOURCE_LABEL[s.source]}</b>
                    {s.sourceUrl && (
                      <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 text-xs text-brand hover:underline">
                        Open <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                    {internal && <span className="block text-xs text-muted">From published reviews</span>}
                  </td>
                  <td className="px-3 py-3">
                    {s.rating != null ? (
                      <span className="flex items-center gap-1.5">
                        <b>{s.rating.toFixed(2)}</b>
                        <Stars value={s.rating} />
                        <span className="text-xs text-muted">({s.ratingCount.toLocaleString("en-IN")})</span>
                      </span>
                    ) : (
                      <span className="text-xs text-muted">Link only</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {row.target?.rating != null ? (
                      <span>
                        <b className="text-sm">{row.target.rating.toFixed(2)}</b> from {row.target.ratingCount.toLocaleString("en-IN")}
                      </span>
                    ) : (
                      <span className="text-muted">None</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted">{day(s.fetchedAt)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    {internal ? (
                      <Link href={`/admin/reviews?tab=all&kind=${s.targetKind}&target=${encodeURIComponent(s.targetId)}`} className="text-xs text-brand hover:underline">
                        See reviews
                      </Link>
                    ) : (
                      <span className="inline-flex gap-1">
                        <IconBtn label="Edit" onClick={() => setEditing(row)}>
                          <Pencil className="size-4" />
                        </IconBtn>
                        <IconBtn
                          label="Remove"
                          onClick={() => {
                            if (confirm(`Remove ${REVIEW_SOURCE_LABEL[s.source]}'s rating for ${row.target?.name ?? s.targetId}?`))
                              remove.mutate({ targetKind: s.targetKind, targetId: s.targetId, source: s.source as Key["source"] });
                          }}
                        >
                          <Trash2 className="size-4" />
                        </IconBtn>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title="Edit rating source">
        {editing && (
          <SourceForm
            key={`${editing.summary.targetId}:${editing.summary.source}:${editing.summary.fetchedAt}`}
            summary={editing.summary}
            target={editing.target}
            saving={put.isPending}
            onCancel={() => setEditing(null)}
            onSave={(v) => put.mutate(v, { onSuccess: () => setEditing(null) })}
          />
        )}
      </Sheet>
    </>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-field hover:text-ink">
      {children}
    </button>
  );
}

export function AddSourceButton() {
  const [open, setOpen] = useState(false);
  const put = useAdminAction<RatingSummaryInput>((v) => ({ url: "/api/admin/ratings", method: "PUT", body: v }), { success: "Rating source saved" });
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> Add rating source
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Add a rating source" description="What another site says about a venue, event, brand or place. Saving a source that's already there replaces it.">
        {open && <SourceForm saving={put.isPending} onCancel={() => setOpen(false)} onSave={(v) => put.mutate(v, { onSuccess: () => setOpen(false) })} />}
      </Sheet>
    </>
  );
}

function SourceForm({
  summary, target: initialTarget, saving, onSave, onCancel,
}: { summary?: RatingSummary; target?: ReviewTargetInfo | null; saving: boolean; onSave: (v: RatingSummaryInput) => void; onCancel: () => void }) {
  const [target, setTarget] = useState<ReviewTargetInfo | null>(initialTarget ?? null);
  const [source, setSource] = useState<Key["source"]>((summary?.source as Key["source"]) ?? "google");
  const [rating, setRating] = useState(summary?.rating != null ? String(summary.rating) : "");
  const [count, setCount] = useState(summary?.ratingCount ? String(summary.ratingCount) : "");
  const [url, setUrl] = useState(summary?.sourceUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const google = source === "google";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return setError("Pick what it's about");
    const r = Number(rating);
    const n = Number(count);
    if (google && !url.trim()) return setError("Add the Google Business Profile link");
    if (!google && (!(r >= 1 && r <= 5) || !(Number.isInteger(n) && n > 0))) return setError("Give a rating from 1 to 5 and how many ratings it's from");
    setError(null);
    onSave({ targetKind: target.kind, targetId: target.id, source, rating: google ? null : r, ratingCount: google ? 0 : n, sourceUrl: url.trim() || null });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
      <div className={label}>
        About
        {summary ? (
          <span className="rounded-xl border border-line bg-field/60 px-3 py-2 text-sm font-normal">
            <b>{target?.name ?? summary.targetId}</b> <span className="text-xs text-muted">{REVIEW_TARGET_LABEL[summary.targetKind]}</span>
          </span>
        ) : (
          <TargetPicker value={target} onPick={setTarget} />
        )}
      </div>
      <label className={label}>
        Source
        <Select value={source} disabled={!!summary} onChange={(val) => setSource(val as Key["source"])} className={field}>
          {EXTERNAL.map((s) => (
            <option key={s} value={s}>
              {REVIEW_SOURCE_LABEL[s]}
            </option>
          ))}
        </Select>
      </label>
      {google ? (
        <p className="rounded-xl bg-field px-3 py-2 text-xs text-muted">
          Google keeps a link only: its terms don&apos;t let us store its rating or count, so it never feeds the blended rating.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            Rating (1–5)
            <input type="number" min={1} max={5} step={0.01} value={rating} onChange={(e) => setRating(e.target.value)} className={field} />
          </label>
          <label className={label}>
            From how many ratings
            <input type="number" min={1} step={1} value={count} onChange={(e) => setCount(e.target.value)} className={field} />
          </label>
        </div>
      )}
      <label className={label}>
        {google ? "Google Business Profile link" : "Link (optional)"}
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className={field} />
      </label>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
