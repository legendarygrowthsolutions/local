"use client";

import { Select } from "@/components/ui/select";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, MapPin, Plus, Search, Trash2, X } from "lucide-react";
import type { Guide, GuideFaq, GuideInput } from "@/contracts";
import type { GuideTarget } from "@/services/guides";
import { api, qs } from "@/lib/api/client";
import { imageToDataUrl } from "@/features/host-wizard/fields";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { urlId } from "@/lib/url-id";

type Opt = { id: string; name: string };

type DraftItem =
  | { key: string; kind: "listing" | "venue"; targetId: string; label: string; sub: string; live: boolean; blurb: string }
  | { key: string; kind: "place"; name: string; areaId: string; address: string; lat: string; lng: string; mapsUrl: string; image: string | null; blurb: string };

type Draft = {
  cityId: string;
  slug: string;
  title: string;
  intro: string;
  categoryId: string;
  authorName: string;
  cover: string | null;
  faq: GuideFaq[];
  items: DraftItem[];
};

const input = "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-[15px] outline-none focus:border-brand disabled:bg-field disabled:text-muted";
const area = "w-full rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-[15px] leading-relaxed outline-none focus:border-brand";
const card = "flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 md:p-5";
const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
let keySeq = 0;
const nextKey = () => `k${++keySeq}`;
const optNum = (s: string) => (s.trim() === "" ? null : Number(s));

function fromGuide(g: Guide | null, targets: Record<string, GuideTarget>, defaults: { cityId: string }): Draft {
  if (!g) return { cityId: defaults.cityId, slug: "", title: "", intro: "", categoryId: "", authorName: "", cover: null, faq: [], items: [] };
  return {
    cityId: g.cityId,
    slug: g.slug,
    title: g.title,
    intro: g.intro,
    categoryId: g.categoryId ?? "",
    authorName: g.authorName,
    cover: g.coverMediaId ? `/media/${g.coverMediaId}` : null,
    faq: g.faq,
    items: g.items.map((it): DraftItem => {
      if (it.kind === "place")
        return {
          key: nextKey(),
          kind: "place",
          name: it.name ?? "",
          areaId: it.areaId ?? "",
          address: it.address ?? "",
          lat: it.lat == null ? "" : String(it.lat),
          lng: it.lng == null ? "" : String(it.lng),
          mapsUrl: it.mapsUrl ?? "",
          image: it.imageMediaId ? `/media/${it.imageMediaId}` : null,
          blurb: it.blurb,
        };
      const id = (it.kind === "listing" ? it.listingId : it.venueId) ?? "";
      const t = targets[id];
      return { key: nextKey(), kind: it.kind, targetId: id, label: t?.title ?? id, sub: t?.sub ?? "", live: t?.live ?? false, blurb: it.blurb };
    }),
  };
}

function toInput(d: Draft): GuideInput {
  return {
    cityId: d.cityId,
    slug: d.slug,
    title: d.title,
    intro: d.intro,
    categoryId: d.categoryId || null,
    authorName: d.authorName,
    cover: d.cover,
    faq: d.faq.filter((f) => f.q.trim() || f.a.trim()),
    items: d.items.map((it): GuideInput["items"][number] => {
      if (it.kind !== "place") return it.kind === "listing" ? { kind: "listing", listingId: it.targetId, blurb: it.blurb } : { kind: "venue", venueId: it.targetId, blurb: it.blurb };
      return {
        kind: "place",
        name: it.name,
        areaId: it.areaId || null,
        address: it.address || null,
        lat: optNum(it.lat),
        lng: optNum(it.lng),
        mapsUrl: it.mapsUrl.trim() || null,
        image: it.image,
        blurb: it.blurb,
      };
    }),
  };
}

function Label({ title, hint, children, className }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-sm font-semibold">{title}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

function ImagePick({ value, onChange, label }: { value: string | null; onChange: (v: string | null) => void; label: string }) {
  return (
    <div className="flex items-center gap-3">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="" className="h-16 w-24 rounded-lg border border-line object-cover" />
      ) : (
        <span className="grid h-16 w-24 place-items-center rounded-lg border border-dashed border-line-strong text-muted">
          <ImagePlus className="size-5" />
        </span>
      )}
      <label className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "cursor-pointer")}>
        {value ? "Replace" : label}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onChange(await imageToDataUrl(f, 1200));
          }}
        />
      </label>
      {value && (
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          Remove
        </Button>
      )}
    </div>
  );
}

function TargetPicker({ cityId, exclude, onPick }: { cityId: string; exclude: Set<string>; onPick: (t: GuideTarget) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isFetching } = useQuery({
    queryKey: ["guide-targets", cityId, debounced],
    queryFn: () => api<{ targets: GuideTarget[] }>(`/api/admin/guides/targets${qs({ city: cityId, q: debounced })}`),
    enabled: !!cityId,
  });
  const results = (data?.targets ?? []).filter((t) => !exclude.has(t.id));
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input className={cn(input, "pl-9")} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search live listings and venues in this city" aria-label="Search listings and venues" />
      </div>
      <ul className="flex max-h-64 flex-col overflow-y-auto rounded-xl border border-line">
        {results.length === 0 && <li className="px-3 py-3 text-sm text-muted">{isFetching ? "Searching…" : "Nothing found"}</li>}
        {results.map((t) => (
          <li key={t.id} className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{t.title}</span>
              <span className="block truncate text-xs text-muted">
                {t.kind === "venue" ? "Venue" : "Listing"}
                {t.sub ? ` · ${t.sub}` : ""}
              </span>
            </span>
            <Button size="sm" variant="soft" onClick={() => onPick(t)}>
              <Plus className="size-4" /> Add
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GuideEditor({
  guide,
  targets,
  cities,
  categories,
  areas,
  publicHref,
}: {
  guide: Guide | null;
  targets: Record<string, GuideTarget>;
  cities: (Opt & { slug: string })[];
  categories: Opt[];
  areas: Record<string, Opt[]>;
  publicHref: string | null;
}) {
  const router = useRouter();
  const initial = useMemo(() => fromGuide(guide, targets, { cityId: cities[0]?.id ?? "" }), [guide, targets, cities]);
  const [d, setD] = useState<Draft>(initial);
  const [slugTouched, setSlugTouched] = useState(!!guide);
  const dirty = JSON.stringify(toInput(d)) !== JSON.stringify(toInput(initial));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const setItem = (key: string, patch: Partial<DraftItem>) => setD((x) => ({ ...x, items: x.items.map((it) => (it.key === key ? ({ ...it, ...patch } as DraftItem) : it)) }));
  const move = (i: number, by: -1 | 1) =>
    setD((x) => {
      const items = [...x.items];
      const j = i + by;
      if (j < 0 || j >= items.length) return x;
      [items[i], items[j]] = [items[j], items[i]];
      return { ...x, items };
    });
  const linked = d.items.filter((it) => it.kind !== "place").length > 0;
  const picked = new Set(d.items.flatMap((it) => (it.kind === "place" ? [] : [it.targetId])));
  const cityAreas = areas[d.cityId] ?? [];

  const save = useMutation({
    mutationFn: () =>
      api<{ guide: Guide }>(guide ? `/api/admin/guides/${guide.id}` : "/api/admin/guides", { method: guide ? "PUT" : "POST", body: toInput(d) }),
    onSuccess: ({ guide: g }) => {
      toast.success("Guide saved");
      if (!guide) router.replace(`/admin/guides/${urlId(g.id)}`);
      else router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const status = useMutation({
    mutationFn: (s: "draft" | "published") => api<{ guide: Guide }>(`/api/admin/guides/${guide!.id}/status`, { body: { status: s } }),
    onSuccess: ({ guide: g }) => {
      toast.success(g.status === "published" ? "Guide published" : "Guide unpublished");
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/admin/guides/${guide!.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Guide deleted");
      router.replace("/admin/guides");
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const published = guide?.status === "published";

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-5">
        <section className={card}>
          <Label title="Title">
            <input
              className={input}
              value={d.title}
              maxLength={120}
              onChange={(e) => set({ title: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })}
              placeholder="e.g. Best date-night spots in Nagpur"
            />
          </Label>
          <div className="grid gap-3 md:grid-cols-3">
            <Label title="City" hint={linked ? "Remove linked listings to change city" : undefined}>
              <Select className={input} value={d.cityId} disabled={linked} onChange={(val) => set({ cityId: val, items: d.items.map((it) => (it.kind === "place" ? { ...it, areaId: "" } : it)) })}>
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Label>
            <Label title="URL slug" hint={`/${cities.find((c) => c.id === d.cityId)?.slug ?? "city"}/guide/${d.slug || "…"}`}>
              <input
                className={cn(input, "font-mono text-sm")}
                value={d.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80) });
                }}
              />
            </Label>
            <Label title="Category" hint="Fills the “Happening soon” rail">
              <Select className={input} value={d.categoryId} onChange={(val) => set({ categoryId: val })}>
                <option value="">None</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Label>
          </div>
          <Label title="Intro" hint="Plain text. Leave a blank line between paragraphs; lines starting with “- ” become a list.">
            <textarea className={area} rows={7} value={d.intro} onChange={(e) => set({ intro: e.target.value })} />
          </Label>
          <div className="grid gap-3 md:grid-cols-2">
            <Label title="Author">
              <input className={input} value={d.authorName} maxLength={80} onChange={(e) => set({ authorName: e.target.value })} placeholder="Shown as “By …”" />
            </Label>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Cover photo</span>
              <ImagePick value={d.cover} onChange={(cover) => set({ cover })} label="Add cover" />
            </div>
          </div>
        </section>

        <section className={card}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">Items · {d.items.length}</h2>
            <span className="text-xs text-muted">Numbered in this order. Under 5 showing, the page isn&apos;t indexed.</span>
          </div>
          {d.items.length === 0 && <p className="text-sm text-muted">Add live listings and venues below, or a place that isn&apos;t on tonite.</p>}
          <ol className="flex flex-col gap-3">
            {d.items.map((it, i) => (
              <li key={it.key} className="flex gap-3 rounded-xl border border-line p-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-sm font-semibold text-surface">{i + 1}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                  {it.kind === "place" ? (
                    <>
                      <div className="grid gap-2.5 md:grid-cols-2">
                        <Label title="Place name">
                          <input className={input} value={it.name} onChange={(e) => setItem(it.key, { name: e.target.value })} />
                        </Label>
                        <Label title="Area">
                          <Select className={input} value={it.areaId} onChange={(val) => setItem(it.key, { areaId: val })}>
                            <option value="">—</option>
                            {cityAreas.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </Select>
                        </Label>
                      </div>
                      <Label title="Address">
                        <input className={input} value={it.address} onChange={(e) => setItem(it.key, { address: e.target.value })} />
                      </Label>
                      <div className="grid gap-2.5 md:grid-cols-[1fr_1fr_2fr]">
                        <Label title="Latitude">
                          <input className={input} inputMode="decimal" value={it.lat} onChange={(e) => setItem(it.key, { lat: e.target.value })} />
                        </Label>
                        <Label title="Longitude">
                          <input className={input} inputMode="decimal" value={it.lng} onChange={(e) => setItem(it.key, { lng: e.target.value })} />
                        </Label>
                        <Label title="Google Maps link" hint="Optional; otherwise built from the pin or name">
                          <input className={input} value={it.mapsUrl} onChange={(e) => setItem(it.key, { mapsUrl: e.target.value })} placeholder="https://maps.app.goo.gl/…" />
                        </Label>
                      </div>
                      <ImagePick value={it.image} onChange={(image) => setItem(it.key, { image })} label="Add photo" />
                    </>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{it.label}</span>
                        <span className="block truncate text-xs text-muted">
                          {it.kind === "venue" ? "Venue" : "Listing"}
                          {it.sub ? ` · ${it.sub}` : ""}
                        </span>
                      </span>
                      {!it.live && <span className="rounded-full bg-warn-tint px-2 py-0.5 text-[11px] font-semibold text-warn">Not live: hidden on the page</span>}
                    </div>
                  )}
                  <Label title="Why it’s here">
                    <textarea className={area} rows={2} value={it.blurb} onChange={(e) => setItem(it.key, { blurb: e.target.value })} />
                  </Label>
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-field disabled:opacity-30" aria-label="Move up">
                    <ArrowUp className="size-4" />
                  </button>
                  <button type="button" disabled={i === d.items.length - 1} onClick={() => move(i, 1)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-field disabled:opacity-30" aria-label="Move down">
                    <ArrowDown className="size-4" />
                  </button>
                  <button type="button" onClick={() => set({ items: d.items.filter((x) => x.key !== it.key) })} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-danger-tint hover:text-danger" aria-label="Remove item">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
          <TargetPicker
            cityId={d.cityId}
            exclude={picked}
            onPick={(t) => set({ items: [...d.items, { key: nextKey(), kind: t.kind, targetId: t.id, label: t.title, sub: t.sub, live: t.live, blurb: "" }] })}
          />
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => set({ items: [...d.items, { key: nextKey(), kind: "place", name: "", areaId: "", address: "", lat: "", lng: "", mapsUrl: "", image: null, blurb: "" }] })}
            >
              <MapPin className="size-4" /> Add a place that isn&apos;t on tonite
            </Button>
          </div>
        </section>

        <section className={card}>
          <h2 className="text-lg font-semibold">FAQ</h2>
          {d.faq.map((f, i) => (
            <div key={i} className="flex gap-2">
              <div className="flex flex-1 flex-col gap-2">
                <input className={input} value={f.q} placeholder="Question" onChange={(e) => set({ faq: d.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} />
                <textarea className={area} rows={2} value={f.a} placeholder="Answer" onChange={(e) => set({ faq: d.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} />
              </div>
              <button type="button" onClick={() => set({ faq: d.faq.filter((_, j) => j !== i) })} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger-tint hover:text-danger" aria-label="Remove question">
                <X className="size-4" />
              </button>
            </div>
          ))}
          <div>
            <Button variant="secondary" size="sm" disabled={d.faq.length >= 20} onClick={() => set({ faq: [...d.faq, { q: "", a: "" }] })}>
              <Plus className="size-4" /> Add a question
            </Button>
          </div>
        </section>
      </div>

      <aside className="flex flex-col gap-3 lg:sticky lg:top-6 lg:self-start">
        <section className={card}>
          <p className="flex items-center gap-2 text-sm">
            Status:
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", published ? "bg-free-tint text-free" : "bg-field text-muted")}>{published ? "Published" : guide ? "Draft" : "New"}</span>
          </p>
          <Button block loading={save.isPending} disabled={!dirty && !!guide} onClick={() => save.mutate()}>
            {guide ? "Save changes" : "Create draft"}
          </Button>
          {guide && (
            <Button
              block
              variant={published ? "secondary" : "dark"}
              loading={status.isPending}
              disabled={dirty}
              title={dirty ? "Save your changes first" : undefined}
              onClick={() => status.mutate(published ? "draft" : "published")}
            >
              {published ? "Unpublish" : "Publish"}
            </Button>
          )}
          {dirty && guide && <p className="text-xs text-muted">Unsaved changes</p>}
          {publicHref && (
            <Link href={publicHref} target="_blank" className="flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
              <ExternalLink className="size-4" /> View public page
            </Link>
          )}
        </section>
        {guide && (
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => {
              if (confirm(`Delete “${guide.title}”? This can't be undone.`)) remove.mutate();
            }}
          >
            <Trash2 className="size-4" /> Delete guide
          </Button>
        )}
      </aside>
    </div>
  );
}
