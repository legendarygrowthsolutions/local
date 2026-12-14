"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Megaphone, Search, Sparkles, Users, X } from "lucide-react";
import type { BroadcastAudience, BroadcastAudienceType, BroadcastInput } from "@/contracts";
import type { AudiencePreview, BroadcastRow } from "@/services/broadcasts";
import type { BroadcastTarget } from "@/repositories/types";
import { api, qs } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { cn } from "@/lib/utils";

type Option = { id: string; name: string };
type TargetType = "listing" | "venue" | "host";

const AUDIENCES: { type: BroadcastAudienceType; label: string; hint: string }[] = [
  { type: "all", label: "Everyone", hint: "Every account, or everyone in one city" },
  { type: "booked_listing", label: "Booked an event", hint: "People with a booking for one listing" },
  { type: "booked_venue", label: "Booked at a venue", hint: "People with a court or slot booking at one venue" },
  { type: "booked_host", label: "Booked with a host", hint: "Anything from one host's listings and venues" },
  { type: "booked_any", label: "Booked recently", hint: "Anyone with a booking in a time window" },
  { type: "followers", label: "Follows a host", hint: "People following one brand" },
  { type: "saved", label: "Saved an event", hint: "People who saved one listing" },
  { type: "interest", label: "Interested in a category", hint: "Picked it as an interest" },
  { type: "hosts", label: "Host teams", hint: "Owners and team members of approved hosts" },
];

const PICKER: Partial<Record<BroadcastAudienceType, { type: TargetType; label: string }>> = {
  booked_listing: { type: "listing", label: "Event or listing" },
  saved: { type: "listing", label: "Event or listing" },
  booked_venue: { type: "venue", label: "Venue" },
  booked_host: { type: "host", label: "Host" },
  followers: { type: "host", label: "Host" },
};
const HAS_CITY: BroadcastAudienceType[] = ["all", "booked_any", "interest", "hosts"];
const HAS_UPCOMING: BroadcastAudienceType[] = ["booked_listing", "booked_venue", "booked_host"];
const WINDOWS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last year" },
  { value: "", label: "Any time" },
];

const field = "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-[15px] outline-none focus:border-brand";
const labelCls = "text-sm font-semibold";

interface Draft {
  type: BroadcastAudienceType;
  target: BroadcastTarget | null;
  cityId: string;
  upcomingOnly: boolean;
  sinceDays: string;
  category: string;
  kind: "update" | "promo";
  title: string;
  body: string;
  href: string;
}

const blank: Draft = { type: "booked_listing", target: null, cityId: "", upcomingOnly: true, sinceDays: "30", category: "", kind: "update", title: "", body: "", href: "" };

/** The audience as the API takes it, or null while a required pick is missing. */
function toAudience(d: Draft): BroadcastAudience | null {
  const cityId = d.cityId || null;
  switch (d.type) {
    case "all":
      return { type: "all", cityId };
    case "booked_any":
      return { type: "booked_any", cityId, sinceDays: d.sinceDays ? Number(d.sinceDays) : null };
    case "booked_listing":
      return d.target ? { type: "booked_listing", listingId: d.target.id, upcomingOnly: d.upcomingOnly } : null;
    case "booked_venue":
      return d.target ? { type: "booked_venue", venueId: d.target.id, upcomingOnly: d.upcomingOnly } : null;
    case "booked_host":
      return d.target ? { type: "booked_host", hostId: d.target.id, upcomingOnly: d.upcomingOnly } : null;
    case "followers":
      return d.target ? { type: "followers", hostId: d.target.id } : null;
    case "saved":
      return d.target ? { type: "saved", itemId: d.target.id } : null;
    case "interest":
      return d.category ? { type: "interest", category: d.category, cityId } : null;
    case "hosts":
      return { type: "hosts", cityId };
  }
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function TargetPicker({ type, label, value, onChange }: { type: TargetType; label: string; value: BroadcastTarget | null; onChange: (t: BroadcastTarget | null) => void }) {
  const [q, setQ] = useState("");
  const term = useDebounced(q.trim(), 250);
  const results = useQuery({
    queryKey: ["admin", "broadcast-targets", type, term],
    queryFn: ({ signal }) => api<{ items: BroadcastTarget[] }>(`/api/admin/broadcasts/targets${qs({ type, q: term })}`, { signal }).then((r) => r.items),
    enabled: term.length >= 2 && !value,
    staleTime: 30_000,
  });
  if (value)
    return (
      <div className="flex min-h-11 items-center gap-2 rounded-xl border border-brand bg-tint/40 px-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{value.label}</span>
          {value.sub && <span className="block truncate text-xs text-muted">{value.sub}</span>}
        </span>
        <button type="button" onClick={() => onChange(null)} aria-label={`Clear ${label.toLowerCase()}`} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-field hover:text-ink">
          <X className="size-4" />
        </button>
      </div>
    );
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search by ${type === "host" ? "brand" : "name"}`} aria-label={label} className={cn(field, "pl-9")} />
      {term.length >= 2 && (
        <ul className="absolute inset-x-0 top-[calc(100%+6px)] z-20 max-h-72 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-lift">
          {results.isFetching && !results.data ? (
            <li className="px-3 py-2.5 text-sm text-muted">Searching…</li>
          ) : results.data?.length ? (
            results.data.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => (onChange(r), setQ(""))} className="flex w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-field">
                  <span className="truncate text-sm font-semibold">{r.label}</span>
                  {r.sub && <span className="truncate text-xs text-muted">{r.sub}</span>}
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-2.5 text-sm text-muted">Nothing matches “{term}”</li>
          )}
        </ul>
      )}
    </div>
  );
}

export function BroadcastComposer({ cities, categories, history }: { cities: Option[]; categories: { slug: string; name: string }[]; history: BroadcastRow[] }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(blank);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"send" | "test" | null>(null);
  const set = (patch: Partial<Draft>) => {
    setConfirming(false);
    setD((x) => ({ ...x, ...patch }));
  };

  const audience = toAudience(d);
  const key = useDebounced(JSON.stringify({ audience, kind: d.kind }), 300);
  const preview = useQuery({
    queryKey: ["admin", "broadcast-preview", key],
    queryFn: ({ signal }) => api<AudiencePreview>("/api/admin/broadcasts/preview", { method: "POST", body: JSON.parse(key), signal }),
    enabled: !!JSON.parse(key).audience,
    staleTime: 10_000,
  });
  const reach = audience && preview.data && !preview.isFetching ? preview.data.reach : null;

  const hrefOk = d.href.trim() === "" || /^\/(?!\/)\S*$/.test(d.href.trim());
  const ready = !!audience && d.title.trim().length >= 3 && d.title.trim().length <= 80 && d.body.length <= 500 && hrefOk;
  const input = (): BroadcastInput => ({ title: d.title.trim(), body: d.body.trim(), href: d.href.trim() || null, kind: d.kind, audience: audience! });

  async function send(test: boolean) {
    setBusy(test ? "test" : "send");
    try {
      if (test) {
        await api("/api/admin/broadcasts/test", { body: input() });
        toast.success("Sent to your inbox");
      } else {
        const r = await api<{ broadcast: { recipients: number } }>("/api/admin/broadcasts", { body: input() });
        toast.success(`Sent to ${r.broadcast.recipients.toLocaleString("en-IN")} ${r.broadcast.recipients === 1 ? "person" : "people"}`);
        setD({ ...blank });
        setConfirming(false);
        router.refresh();
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const picker = PICKER[d.type];
  const cityOptions = [{ value: "", label: "All cities" }, ...cities.map((c) => ({ value: c.id, label: c.name }))];

  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="flex flex-col gap-6">
          {/* Audience */}
          <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
            <h2 className="text-base font-semibold">Who gets it</h2>
            <div role="radiogroup" aria-label="Audience" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {AUDIENCES.map((a) => (
                <button
                  key={a.type}
                  type="button"
                  role="radio"
                  aria-checked={d.type === a.type}
                  onClick={() => set({ type: a.type, target: PICKER[a.type]?.type === PICKER[d.type]?.type ? d.target : null })}
                  className={cn("flex flex-col gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-colors", d.type === a.type ? "border-brand bg-tint/40" : "border-line hover:border-line-strong")}
                >
                  <span className="text-sm font-semibold">{a.label}</span>
                  <span className="text-xs text-muted">{a.hint}</span>
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {picker && (
                <label className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className={labelCls}>{picker.label}</span>
                  <TargetPicker type={picker.type} label={picker.label} value={d.target} onChange={(target) => set({ target })} />
                </label>
              )}
              {d.type === "interest" && (
                <div className="flex flex-col gap-1.5">
                  <span className={labelCls}>Category</span>
                  <Combobox label="Category" value={d.category} onChange={(category) => set({ category })} options={categories.map((c) => ({ value: c.slug, label: c.name }))} searchable placeholder="Choose a category" />
                </div>
              )}
              {HAS_CITY.includes(d.type) && (
                <div className="flex flex-col gap-1.5">
                  <span className={labelCls}>City</span>
                  <Combobox label="City" value={d.cityId} onChange={(cityId) => set({ cityId })} options={cityOptions} searchable={cities.length > 8} />
                </div>
              )}
              {d.type === "booked_any" && (
                <div className="flex flex-col gap-1.5">
                  <span className={labelCls}>Booked in</span>
                  <Combobox label="Booked in" value={d.sinceDays} onChange={(sinceDays) => set({ sinceDays })} options={WINDOWS} />
                </div>
              )}
              {HAS_UPCOMING.includes(d.type) && (
                <label className="flex items-center gap-2.5 text-sm sm:col-span-2">
                  <input type="checkbox" checked={d.upcomingOnly} onChange={(e) => set({ upcomingOnly: e.target.checked })} className="size-4 accent-[var(--color-brand)]" />
                  Only people whose booking is still to come
                </label>
              )}
            </div>
          </section>

          {/* Message */}
          <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
            <h2 className="text-base font-semibold">Message</h2>
            <div role="radiogroup" aria-label="Type" className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  { kind: "update", icon: Megaphone, label: "Update", hint: "News about something they booked or follow. Reaches everyone in the audience." },
                  { kind: "promo", icon: Sparkles, label: "Offer or pick", hint: "Marketing. Only reaches people who switched “Offers and picks” on." },
                ] as const
              ).map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  role="radio"
                  aria-checked={d.kind === k.kind}
                  onClick={() => set({ kind: k.kind })}
                  className={cn("flex gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors", d.kind === k.kind ? "border-brand bg-tint/40" : "border-line hover:border-line-strong")}
                >
                  <k.icon className="mt-0.5 size-4 flex-none text-brand" aria-hidden />
                  <span>
                    <span className="block text-sm font-semibold">{k.label}</span>
                    <span className="block text-xs text-muted">{k.hint}</span>
                  </span>
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="flex justify-between">
                <span className={labelCls}>Title</span>
                <span className={cn("text-xs", d.title.length > 80 ? "text-danger" : "text-muted")}>{d.title.length}/80</span>
              </span>
              <input value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="Gates open at 5 PM tonight" className={field} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="flex justify-between">
                <span className={labelCls}>Message</span>
                <span className={cn("text-xs", d.body.length > 500 ? "text-danger" : "text-muted")}>{d.body.length}/500</span>
              </span>
              <textarea value={d.body} onChange={(e) => set({ body: e.target.value })} rows={4} placeholder="Optional. A line or two of detail." className={cn(field, "h-auto py-2.5")} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={labelCls}>Link</span>
              <input value={d.href} onChange={(e) => set({ href: e.target.value })} placeholder="/nagpur/e/… (optional, a page on this site)" className={cn(field, !hrefOk && "border-danger")} />
              {!hrefOk && <span className="text-xs text-danger">Use a link on this site, starting with /</span>}
            </label>
          </section>
        </div>

        {/* Preview + send */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
          <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
            <h2 className="text-base font-semibold">Preview</h2>
            <div className="flex gap-3 rounded-xl border border-line bg-tint/30 p-3">
              <span className="grid size-9 flex-none place-items-center rounded-full bg-tint text-brand">
                {d.kind === "promo" ? <Sparkles className="size-[18px]" /> : <Megaphone className="size-[18px]" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{d.title.trim() || "Your title"}</span>
                  <span className="text-xs text-muted">Just now</span>
                </span>
                {d.body.trim() && <span className="mt-0.5 block whitespace-pre-line text-[13px] leading-snug text-muted">{d.body.trim()}</span>}
              </span>
            </div>
            <div className="flex items-start gap-2.5 rounded-xl bg-field px-3 py-2.5 text-sm" aria-live="polite">
              <Users className="mt-0.5 size-4 flex-none text-muted" aria-hidden />
              {!audience ? (
                <span className="text-muted">Pick who gets it to see how many people it reaches.</span>
              ) : reach === null ? (
                <span className="text-muted">Counting…</span>
              ) : (
                <span>
                  <b>{reach.toLocaleString("en-IN")}</b> {reach === 1 ? "person" : "people"}
                  <span className="block text-xs text-muted">{preview.data!.label}</span>
                  {preview.data!.optedOut > 0 && <span className="block text-xs text-muted">{preview.data!.optedOut.toLocaleString("en-IN")} more have offers switched off</span>}
                </span>
              )}
            </div>
            <p className="text-xs text-muted">Goes to their in-app inbox and bell. No SMS or WhatsApp is sent.</p>
            {confirming ? (
              <div className="flex flex-col gap-2 rounded-xl border border-brand p-3">
                <p className="text-sm">
                  Send to <b>{reach?.toLocaleString("en-IN")}</b> {reach === 1 ? "person" : "people"}? This can’t be undone.
                </p>
                <div className="flex gap-2">
                  <Button className="flex-1" loading={busy === "send"} onClick={() => send(false)}>
                    Send now
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy === "send"}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button block disabled={!ready || !reach} onClick={() => setConfirming(true)}>
                {reach ? `Send to ${reach.toLocaleString("en-IN")} ${reach === 1 ? "person" : "people"}` : "Send"}
              </Button>
            )}
            <Button variant="secondary" block disabled={!ready} loading={busy === "test"} onClick={() => send(true)}>
              Send a test to my inbox
            </Button>
          </section>
        </aside>
      </div>

      {/* History */}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Sent</h2>
        {history.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong bg-surface px-5 py-8 text-center text-sm text-muted">Nothing sent yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  {["Sent", "Message", "Audience", "Type", "Reached"].map((h) => (
                    <th key={h} className="border-b border-line px-4 py-2.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((b) => (
                  <tr key={b.id} className="border-b border-line align-top last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-muted">
                      {new Date(b.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                      {b.sentByName && <span className="block text-xs">by {b.sentByName}</span>}
                    </td>
                    <td className="max-w-[340px] px-4 py-3">
                      <span className="block font-semibold">{b.title}</span>
                      {b.body && <span className="line-clamp-2 block text-xs text-muted">{b.body}</span>}
                      {b.href && <span className="block truncate text-xs text-brand">{b.href}</span>}
                    </td>
                    <td className="px-4 py-3">{b.audienceLabel}</td>
                    <td className="px-4 py-3">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", b.kind === "promo" ? "bg-warn-tint text-warn" : "bg-tint text-brand-ink")}>{b.kind === "promo" ? "Offer" : "Update"}</span>
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums">{b.recipients.toLocaleString("en-IN")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
