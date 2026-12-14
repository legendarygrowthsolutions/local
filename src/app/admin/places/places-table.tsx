"use client";

import { Select } from "@/components/ui/select";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, EyeOff, Eye, GitMerge, MoveRight, Pencil, Sparkles } from "lucide-react";
import { api } from "@/lib/api/client";
import { PLACE_TYPE_IDS, PLACE_TYPES, type PlaceType } from "@/lib/places";
import type { AdminPlaceRow } from "@/services/places-admin";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { PlaceForm, type PlaceFormPayload } from "@/components/places/place-form";
import { PlaceEditorialForm } from "@/components/places/place-editorial-form";
import type { PlaceEditorial } from "@/contracts";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type Bulk = { action: "hide" | "unhide" | "verify"; ids: string[] } | { action: "retype"; ids: string[]; type: PlaceType };

const STATUS: Record<string, string> = { unverified: "bg-field text-muted", verified: "bg-free-tint text-free", hidden: "bg-danger-tint text-danger" };

export function PlacesTable({ rows }: { rows: AdminPlaceRow[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkType, setBulkType] = useState<PlaceType>("restaurant");
  const [editing, setEditing] = useState<AdminPlaceRow | null>(null);
  const [curating, setCurating] = useState<AdminPlaceRow | null>(null);
  const [moving, setMoving] = useState<AdminPlaceRow | null>(null);
  const [merging, setMerging] = useState<AdminPlaceRow | null>(null);
  const bulk = useAdminAction<Bulk>((v) => ({ url: "/api/admin/places/bulk", body: v }), { success: "Updated" });
  const edit = useAdminAction<{ id: string; body: PlaceFormPayload }>((v) => ({ url: `/api/admin/places/${v.id}`, method: "PATCH", body: v.body }), { success: "Saved" });
  const curate = useAdminAction<{ id: string; editorial: PlaceEditorial | null }>((v) => ({ url: `/api/admin/places/${v.id}`, method: "PATCH", body: { editorial: v.editorial } }), { success: "Page content saved" });
  const move = useAdminAction<{ id: string; brand: string }>((v) => ({ url: `/api/admin/places/${v.id}/move`, body: { brand: v.brand } }), { success: "Moved" });
  const merge = useAdminAction<{ from: string; into: string }>((v) => ({ url: "/api/admin/places/merge", body: v }), { success: "Brands merged" });

  // Rows change after every action (router.refresh); selections that are gone don't count.
  const ids = [...selected].filter((id) => rows.some((r) => r.place.id === id));
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.place.id));
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));

  return (
    <>
      {ids.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-2xl bg-feature px-4 py-2.5 text-sm text-white shadow-lg">
          <b>{ids.length} selected</b>
          <Button size="sm" variant="onDark" disabled={bulk.isPending} onClick={() => bulk.mutate({ action: "hide", ids })}>
            Hide
          </Button>
          <Button size="sm" variant="onDark" disabled={bulk.isPending} onClick={() => bulk.mutate({ action: "unhide", ids })}>
            Unhide
          </Button>
          <Button size="sm" variant="onDark" disabled={bulk.isPending} onClick={() => bulk.mutate({ action: "verify", ids })}>
            Mark verified
          </Button>
          <span className="flex items-center gap-1.5">
            <Select className="h-9 rounded-lg bg-white/10 px-2 text-white" value={bulkType} onChange={(val) => setBulkType(val as PlaceType)} aria-label="New type">
              {PLACE_TYPE_IDS.map((t) => (
                <option key={t} value={t} className="text-ink">
                  {PLACE_TYPES[t].label}
                </option>
              ))}
            </Select>
            <Button size="sm" variant="onDark" disabled={bulk.isPending} onClick={() => bulk.mutate({ action: "retype", ids, type: bulkType })}>
              Retype
            </Button>
          </span>
          <button type="button" className="ml-auto text-xs underline" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}
      <section className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[1100px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="border-b border-line px-3 py-2.5">
                <input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.place.id)))} className="accent-brand" />
              </th>
              {["Place", "Brand", "Type / Foursquare categories", "Status", "Contact", ""].map((h, i) => (
                <th key={i} className="border-b border-line px-3 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const p = r.place;
              return (
                <tr key={p.id} className={cn("border-b border-line align-top last:border-0", selected.has(p.id) && "bg-tint/60")}>
                  <td className="px-3 py-3">
                    <input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="accent-brand" />
                  </td>
                  <td className="max-w-[16rem] px-3 py-3">
                    <b className="block">{p.name}</b>
                    <span className="block text-xs text-muted">{[r.area, r.city.name].filter(Boolean).join(", ")}</span>
                    <span className="block font-mono text-[11px] text-muted">/{p.slug}</span>
                    {p.address && <span className="block truncate text-xs text-muted" title={p.address}>{p.address}</span>}
                  </td>
                  <td className="max-w-[12rem] px-3 py-3">
                    {r.brand ? (
                      <>
                        <Link href={`/admin/places?brand=${r.brand.slug}`} className="font-semibold hover:underline">
                          {r.brand.name}
                        </Link>
                        <span className="mt-0.5 flex flex-wrap gap-1 text-[11px]">
                          <span className={cn("rounded-full px-1.5 py-px font-semibold", r.brand.claimed ? "bg-free-tint text-free" : "bg-field text-muted")}>{r.brand.claimed ? "Claimed" : "Unclaimed"}</span>
                          {r.brand.status === "rejected" && <span className="rounded-full bg-danger-tint px-1.5 py-px font-semibold text-danger">Retired</span>}
                          {r.siblings > 0 && <span className="text-muted">+{r.siblings} more</span>}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="max-w-[18rem] px-3 py-3">
                    <Select
                      className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm"
                      value={p.type}
                      disabled={bulk.isPending}
                      onChange={(val) => bulk.mutate({ action: "retype", ids: [p.id], type: val as PlaceType })}
                      aria-label={`Type of ${p.name}`}
                    >
                      {PLACE_TYPE_IDS.map((t) => (
                        <option key={t} value={t}>
                          {PLACE_TYPES[t].label}
                        </option>
                      ))}
                    </Select>
                    {p.fsqCategories.length > 0 && (
                      <ul className="mt-1 text-[11px] leading-snug text-muted">
                        {p.fsqCategories.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS[p.status])}>{p.status}</span>
                    <span className="mt-1 block text-[11px] text-muted">
                      {p.source === "fsq" ? "Foursquare" : p.source === "khelomore" ? "KheloMore" : "Manual"}
                      {p.googlePlaceId ? ` · Google${p.googleBusinessStatus ? ` ${p.googleBusinessStatus.toLowerCase().replace(/_/g, " ")}` : ""}` : " · no Google id"}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {p.phone && <span className="block font-mono">{p.phone}</span>}
                    {p.website && (
                      <a href={p.website} target="_blank" rel="noopener noreferrer" className="block max-w-[10rem] truncate text-brand hover:underline">
                        {p.website.replace(/^https?:\/\//, "")}
                      </a>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <span className="inline-flex gap-1">
                      {p.status === "hidden" ? (
                        <IconBtn label="Unhide" onClick={() => bulk.mutate({ action: "unhide", ids: [p.id] })}>
                          <Eye className="size-4" />
                        </IconBtn>
                      ) : (
                        <IconBtn label="Hide" onClick={() => bulk.mutate({ action: "hide", ids: [p.id] })}>
                          <EyeOff className="size-4" />
                        </IconBtn>
                      )}
                      {p.status === "unverified" && (
                        <IconBtn label="Mark verified" onClick={() => bulk.mutate({ action: "verify", ids: [p.id] })}>
                          <BadgeCheck className="size-4" />
                        </IconBtn>
                      )}
                      <IconBtn label="Edit details" onClick={() => setEditing(r)}>
                        <Pencil className="size-4" />
                      </IconBtn>
                      <IconBtn label="Page content (picks, must try, notes, testimonials)" onClick={() => setCurating(r)}>
                        <Sparkles className={cn("size-4", p.editorial && "text-brand")} />
                      </IconBtn>
                      <IconBtn label="Move to another brand" onClick={() => setMoving(r)}>
                        <MoveRight className="size-4" />
                      </IconBtn>
                      {r.brand && !r.brand.claimed && (
                        <IconBtn label="Merge this brand into another" onClick={() => setMerging(r)}>
                          <GitMerge className="size-4" />
                        </IconBtn>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing ? `Edit ${editing.place.name}` : "Edit"} className="md:max-w-2xl">
        {editing && (
          <PlaceForm
            key={editing.place.id + editing.place.updatedAt}
            place={editing.place}
            photos={editing.photos}
            admin
            saving={edit.isPending}
            onCancel={() => setEditing(null)}
            onSave={(body) => edit.mutate({ id: editing.place.id, body }, { onSuccess: () => setEditing(null) })}
          />
        )}
      </Sheet>

      <Sheet
        open={!!curating}
        onOpenChange={(o) => !o && setCurating(null)}
        title={curating ? `Page content: ${curating.place.name}` : "Page content"}
        description="Optional curated content shown on the public place page."
        className="md:max-w-2xl"
      >
        {curating && (
          <PlaceEditorialForm
            key={curating.place.id + curating.place.updatedAt}
            row={curating}
            saving={curate.isPending}
            onCancel={() => setCurating(null)}
            onSave={(editorial) => curate.mutate({ id: curating.place.id, editorial }, { onSuccess: () => setCurating(null) })}
          />
        )}
      </Sheet>

      <Sheet open={!!moving} onOpenChange={(o) => !o && setMoving(null)} title="Move to another brand" description={moving ? `${moving.place.name} keeps its URL; only its brand changes.` : undefined}>
        {moving && (
          <BrandPicker
            exclude={moving.brand?.slug}
            busy={move.isPending}
            cta="Move here"
            onPick={(slug) => move.mutate({ id: moving.place.id, brand: slug }, { onSuccess: () => setMoving(null) })}
          />
        )}
      </Sheet>

      <Sheet
        open={!!merging}
        onOpenChange={(o) => !o && setMerging(null)}
        title={merging?.brand ? `Merge ${merging.brand.name}` : "Merge brands"}
        description="Every place of this brand moves into the brand you pick, then this brand is retired. Claimed brands can't be retired, and two claimed brands can't be merged."
      >
        {merging?.brand && (
          <BrandPicker
            exclude={merging.brand.slug}
            busy={merge.isPending}
            cta="Merge into this"
            onPick={(slug) => merge.mutate({ from: merging.brand!.slug, into: slug }, { onSuccess: () => setMerging(null) })}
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

function BrandPicker({ exclude, busy, cta, onPick }: { exclude?: string; busy: boolean; cta: string; onPick: (slug: string) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const results = useQuery({
    queryKey: ["admin", "brands", debounced],
    queryFn: ({ signal }) => api<{ items: { slug: string; name: string; claimed: boolean }[] }>(`/api/admin/places/brands?q=${encodeURIComponent(debounced)}`, { signal }).then((r) => r.items),
    enabled: debounced.length >= 2,
  });
  const items = (results.data ?? []).filter((b) => b.slug !== exclude);
  return (
    <div className="flex flex-col gap-3 pb-2">
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brands by name or handle" className="h-11 rounded-xl border-[1.5px] border-line-strong px-3 text-sm outline-none focus:border-brand" />
      {debounced.length >= 2 && !results.isLoading && items.length === 0 && <p className="text-sm text-muted">No brands match.</p>}
      <ul className="divide-y divide-line rounded-xl border border-line">
        {items.map((b) => (
          <li key={b.slug} className="flex items-center gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <b>{b.name}</b> <span className="font-mono text-xs text-muted">{b.slug}</span>
              {b.claimed && <span className="ml-1.5 rounded-full bg-free-tint px-1.5 py-px text-[11px] font-semibold text-free">Claimed</span>}
            </span>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onPick(b.slug)}>
              {cta}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
