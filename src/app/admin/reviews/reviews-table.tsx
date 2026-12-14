"use client";

import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useState } from "react";
import { ExternalLink, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { REVIEW_SOURCE_LABEL, REVIEW_SOURCES, REVIEW_TARGET_LABEL, type Review, type ReviewAdminInput, type ReviewSource } from "@/contracts";
import type { AdminReviewRow, ReviewTargetInfo } from "@/services/reviews-admin";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { field, label, StarInput, Stars, TargetPicker } from "./bits";

type Bulk = { action: "publish" | "unpublish" | "delete"; ids: string[] };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function ReviewsTable({ rows }: { rows: AdminReviewRow[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<AdminReviewRow | null>(null);
  const bulk = useAdminAction<Bulk>((v) => ({ url: "/api/admin/reviews/bulk", body: v }), {
    success: (v) => (v.action === "delete" ? "Deleted" : v.action === "publish" ? "Published" : "Unpublished"),
  });
  const run = (v: Bulk) => {
    if (v.action === "delete" && !confirm(`Delete ${v.ids.length === 1 ? "this review" : `${v.ids.length} reviews`}? This can't be undone.`)) return;
    bulk.mutate(v, { onSuccess: () => setSelected(new Set()) });
  };

  // Rows change after every action (router.refresh); selections that are gone don't count.
  const ids = [...selected].filter((id) => rows.some((r) => r.review.id === id));
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.review.id));
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));

  return (
    <>
      {ids.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-2xl bg-feature px-4 py-2.5 text-sm text-white shadow-lg">
          <b>{ids.length} selected</b>
          <Button size="sm" variant="onDark" disabled={bulk.isPending} onClick={() => run({ action: "publish", ids })}>
            Publish
          </Button>
          <Button size="sm" variant="onDark" disabled={bulk.isPending} onClick={() => run({ action: "unpublish", ids })}>
            Unpublish
          </Button>
          <Button size="sm" variant="onDark" disabled={bulk.isPending} onClick={() => run({ action: "delete", ids })}>
            Delete
          </Button>
          <button type="button" className="ml-auto text-xs underline" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}
      <section className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="border-b border-line px-3 py-2.5">
                <input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.review.id)))} className="accent-brand" />
              </th>
              {["Review", "About", "Source", "Status", ""].map((h, i) => (
                <th key={i} className="border-b border-line px-3 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const r = row.review;
              return (
                <tr key={r.id} className={cn("border-b border-line align-top last:border-0", selected.has(r.id) && "bg-tint/60")}>
                  <td className="px-3 py-3">
                    <input type="checkbox" aria-label={`Select review by ${r.authorName}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="accent-brand" />
                  </td>
                  <td className="max-w-[26rem] px-3 py-3">
                    <span className="flex items-center gap-2">
                      <Stars value={r.rating} />
                      <b>{r.authorName}</b>
                      <span className="text-xs text-muted">{day(r.reviewedAt)}</span>
                    </span>
                    {r.title && <b className="mt-1 block">{r.title}</b>}
                    {r.body ? <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-ink-2">{r.body}</p> : <p className="mt-0.5 text-xs text-muted">Rating only, no text.</p>}
                    {r.moderationNote && <p className="mt-1 text-xs text-muted">Note: {r.moderationNote}</p>}
                  </td>
                  <td className="max-w-[16rem] px-3 py-3">
                    {row.target ? (
                      <>
                        <span className="mr-1.5 rounded-full bg-field px-1.5 py-px text-[11px] font-medium text-muted">{REVIEW_TARGET_LABEL[r.targetKind]}</span>
                        <Link href={`/admin/reviews?tab=all&kind=${r.targetKind}&target=${encodeURIComponent(r.targetId)}`} className="font-semibold hover:underline">
                          {row.target.name}
                        </Link>
                        {row.court && <span className="block text-xs text-muted">Court: {row.court}</span>}
                        <span className="block text-xs text-muted">{row.target.sub}</span>
                        {row.target.href && (
                          <a href={row.target.href} target="_blank" rel="noopener noreferrer" className="text-xs text-brand hover:underline">
                            Public page
                          </a>
                        )}
                      </>
                    ) : (
                      <span className="text-xs text-danger">
                        Missing {REVIEW_TARGET_LABEL[r.targetKind].toLowerCase()} <span className="font-mono">{r.targetId}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <b className="block text-sm">{REVIEW_SOURCE_LABEL[r.source]}</b>
                    {r.bookingId && <span className="block text-free">Verified booking</span>}
                    {r.sourceUrl && (
                      <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 text-brand hover:underline">
                        Open <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                    {r.sourceRef && <span className="block max-w-[8rem] truncate font-mono text-muted" title={r.sourceRef}>{r.sourceRef}</span>}
                  </td>
                  <td className="px-3 py-3">
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", r.published ? "bg-free-tint text-free" : "bg-field text-muted")}>{r.published ? "Published" : "Unpublished"}</span>
                    {r.publishedAt && <span className="mt-1 block text-[11px] text-muted">since {day(r.publishedAt)}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <span className="inline-flex gap-1">
                      {r.published ? (
                        <IconBtn label="Unpublish" onClick={() => run({ action: "unpublish", ids: [r.id] })}>
                          <EyeOff className="size-4" />
                        </IconBtn>
                      ) : (
                        <IconBtn label="Publish" onClick={() => run({ action: "publish", ids: [r.id] })}>
                          <Eye className="size-4" />
                        </IconBtn>
                      )}
                      <IconBtn label="Edit" onClick={() => setEditing(row)}>
                        <Pencil className="size-4" />
                      </IconBtn>
                      <IconBtn label="Delete" onClick={() => run({ action: "delete", ids: [r.id] })}>
                        <Trash2 className="size-4" />
                      </IconBtn>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <EditReviewSheet row={editing} onClose={() => setEditing(null)} />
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

export function AddReviewButton() {
  const [open, setOpen] = useState(false);
  const create = useAdminAction<ReviewAdminInput>((v) => ({ url: "/api/admin/reviews", body: v }), { success: "Review added" });
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> Add review
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Add a review" description="For a review from another site, add its link so anyone can check it." className="md:max-w-xl">
        {open && <ReviewForm saving={create.isPending} onCancel={() => setOpen(false)} onSave={(v) => create.mutate(v, { onSuccess: () => setOpen(false) })} />}
      </Sheet>
    </>
  );
}

function EditReviewSheet({ row, onClose }: { row: AdminReviewRow | null; onClose: () => void }) {
  const edit = useAdminAction<{ id: string; body: ReviewAdminInput }>((v) => ({ url: `/api/admin/reviews/${v.id}`, method: "PATCH", body: v.body }), { success: "Saved" });
  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()} title="Edit review" className="md:max-w-xl">
      {row && (
        <ReviewForm
          key={row.review.id + row.review.updatedAt}
          review={row.review}
          target={row.target}
          saving={edit.isPending}
          onCancel={onClose}
          onSave={(body) => edit.mutate({ id: row.review.id, body }, { onSuccess: onClose })}
        />
      )}
    </Sheet>
  );
}

function ReviewForm({
  review, target: initialTarget, saving, onSave, onCancel,
}: { review?: Review; target?: ReviewTargetInfo | null; saving: boolean; onSave: (v: ReviewAdminInput) => void; onCancel: () => void }) {
  const [target, setTarget] = useState<ReviewTargetInfo | null>(initialTarget ?? null);
  const [resourceId, setResourceId] = useState(review?.resourceId ?? "");
  const [source, setSource] = useState<ReviewSource>(review?.source ?? "internal");
  const [sourceUrl, setSourceUrl] = useState(review?.sourceUrl ?? "");
  const [sourceRef, setSourceRef] = useState(review?.sourceRef ?? "");
  const [authorName, setAuthorName] = useState(review?.authorName ?? "");
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [title, setTitle] = useState(review?.title ?? "");
  const [body, setBody] = useState(review?.body ?? "");
  // Calendar day in IST (en-CA formats as YYYY-MM-DD), not the UTC day of the timestamp.
  const [reviewedAt, setReviewedAt] = useState(() => new Date(review?.reviewedAt ?? Date.now()).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const [published, setPublished] = useState(review?.published ?? true);
  const [note, setNote] = useState(review?.moderationNote ?? "");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return setError("Pick what the review is about");
    if (!rating) return setError("Pick the stars");
    if (!authorName.trim()) return setError("Who wrote it?");
    setError(null);
    onSave({
      targetKind: target.kind,
      targetId: target.id,
      resourceId: target.kind === "venue" && resourceId ? resourceId : null,
      source,
      sourceUrl: sourceUrl.trim() || null,
      sourceRef: sourceRef.trim() || null,
      authorName: authorName.trim(),
      rating,
      title: title.trim() || null,
      body: body.trim() || null,
      reviewedAt,
      published,
      moderationNote: note.trim() || null,
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
      <div className={label}>
        About
        <TargetPicker
          value={target}
          onPick={(t) => {
            setTarget(t);
            setResourceId("");
          }}
        />
      </div>
      {target?.kind === "venue" && (target.courts?.length ?? 0) > 0 && (
        <label className={label}>
          Court (optional)
          <Select value={resourceId} onChange={(val) => setResourceId(val)} className={field}>
            <option value="">The venue as a whole</option>
            {target.courts!.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      <div className={label}>
        Stars
        <StarInput value={rating} onChange={setRating} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Written by
          <input value={authorName} onChange={(e) => setAuthorName(e.target.value)} maxLength={120} className={field} />
        </label>
        <label className={label}>
          Written on
          <input type="date" value={reviewedAt} onChange={(e) => setReviewedAt(e.target.value)} className={field} />
        </label>
      </div>
      <label className={label}>
        Title (optional)
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={field} />
      </label>
      <label className={label}>
        Review (optional)
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={5} className={cn(field, "h-auto py-2")} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Source
          <Select value={source} onChange={(val) => setSource(val as ReviewSource)} className={field}>
            {REVIEW_SOURCES.map((s) => (
              <option key={s} value={s}>
                {REVIEW_SOURCE_LABEL[s]}
              </option>
            ))}
          </Select>
        </label>
        <label className={label}>
          Source id (optional)
          <input value={sourceRef} onChange={(e) => setSourceRef(e.target.value)} maxLength={200} placeholder="The site's own id, if any" className={field} />
        </label>
      </div>
      <label className={label}>
        Link (optional)
        <input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://…" className={field} />
      </label>
      {source === "google" && (
        <p className="rounded-xl bg-warn-tint px-3 py-2 text-xs text-warn">
          Google&apos;s terms don&apos;t allow copying its reviews or ratings. To show a Google Business Profile, add its link under Rating sources instead.
        </p>
      )}
      <label className={label}>
        Moderation note (optional, admins only)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={field} />
      </label>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="size-4 accent-brand" />
        Published (shown, and counted in the rating)
      </label>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : review ? "Save" : "Add review"}
        </Button>
      </div>
    </form>
  );
}
