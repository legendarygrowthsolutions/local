"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Copy, ExternalLink, Upload } from "lucide-react";
import { api } from "@/lib/api/client";
import type { EventSource, ExportInfo, ExportSource, SyncReport } from "@/services/events-sync";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SOURCES: { id: EventSource; name: string; how: string }[] = [
  { id: "bookmyshow", name: "BookMyShow", how: "Browser export" },
  { id: "district", name: "District", how: "Fetched live" },
  { id: "ticketwings", name: "TicketWings", how: "Fetched live" },
  { id: "sortmyscene", name: "SortMyScene", how: "Browser export" },
  { id: "nagpurevents", name: "NagpurEvents", how: "Fetched live, fills gaps only" },
];
const EXPORT_SITES: Record<ExportSource, { name: string; url: string }> = {
  bookmyshow: { name: "BookMyShow", url: "https://in.bookmyshow.com/explore/events-nagpur" },
  sortmyscene: { name: "SortMyScene", url: "https://sortmyscene.com/nagpur/events" },
};
const CHANGE: Record<string, string> = { source: "booking link", dates: "dates", tickets: "tickets", venue: "venue", poster: "poster" };

const card = "rounded-2xl border border-line bg-surface";
const input = "h-10 rounded-xl border border-line-strong bg-surface px-3 text-sm";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "unknown date";
const startLabel = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function EventSync({
  defaultFrom,
  defaultTo,
  exports: initialExports,
  counts,
  script,
}: {
  defaultFrom: string;
  defaultTo: string;
  exports: Record<ExportSource, ExportInfo | null>;
  counts: Record<EventSource, { total: number; upcoming: number }>;
  script: string | null;
}) {
  const router = useRouter();
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [only, setOnly] = useState<EventSource[]>(SOURCES.map((s) => s.id));
  const [prune, setPrune] = useState(true);
  const [exports, setExports] = useState(initialExports);
  const [report, setReport] = useState<SyncReport | null>(null);
  // A real sync is offered once a preview with the same settings has run.
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const key = JSON.stringify({ from, to, only, prune, exports });

  const sync = useMutation({
    mutationFn: (dry: boolean) => api<{ report: SyncReport }>("/api/admin/events", { body: { from, to, dry, prune, only } }),
    onSuccess: ({ report }) => {
      setReport(report);
      if (report.dry) setPreviewKey(key);
      else {
        setPreviewKey(null);
        toast.success(`Synced: ${report.added.length} new, ${report.updated.length} updated, ${report.removed.length} removed`);
        router.refresh();
      }
    },
    onError: (e) => toast.error(e.message),
  });

  const upload = useMutation({
    mutationFn: async ({ source, file }: { source: ExportSource; file: File }) => {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error("That file isn't JSON. Upload the file the export script downloaded.");
      }
      return api<{ export: ExportInfo }>("/api/admin/events/export", { body: { source, data } });
    },
    onSuccess: ({ export: info }) => {
      setExports((x) => ({ ...x, [info.source]: info }));
      toast.success(`${EXPORT_SITES[info.source].name} export saved: ${info.events} events`);
    },
    onError: (e) => toast.error(e.message),
  });

  const toggle = (id: EventSource) => setOnly((o) => (o.includes(id) ? o.filter((x) => x !== id) : SOURCES.map((s) => s.id).filter((s) => s === id || o.includes(s))));
  const previewed = previewKey === key && report?.dry;
  const busy = sync.isPending;

  return (
    <div className="flex flex-col gap-6">
      {/* Settings */}
      <section className={cn(card, "flex flex-col gap-5 p-5")}>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Events from
            <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            to
            <input type="date" className={input} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          <p className="pb-2.5 text-xs text-muted">Dates are in IST and include both ends. Events that have already ended are skipped.</p>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">Sources</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SOURCES.map((s) => {
              const on = only.includes(s.id);
              const exp = s.id === "bookmyshow" || s.id === "sortmyscene" ? exports[s.id] : undefined;
              return (
                <label key={s.id} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 text-sm", on ? "border-brand bg-tint/40" : "border-line-strong")}>
                  <input type="checkbox" className="mt-0.5 accent-brand" checked={on} onChange={() => toggle(s.id)} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <b>{s.name}</b>
                    <span className="text-xs text-muted">
                      {s.how}
                      {exp !== undefined && (exp ? ` · ${exp.events} events, ${when(exp.crawledAt)}` : " · none uploaded")}
                    </span>
                    <span className="text-xs text-muted">
                      {counts[s.id].upcoming} upcoming listed · {counts[s.id].total} in all
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 accent-brand" checked={prune} onChange={(e) => setPrune(e.target.checked)} />
          <span>
            <b>Remove events a site no longer lists</b>
            <span className="block text-xs text-muted">
              Upcoming events within the dates above. District and TicketWings events go only when their own page says they are gone or cancelled. For BookMyShow and SortMyScene, anything missing from the last upload goes, so check the preview.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button variant="secondary" loading={busy && sync.variables === true} disabled={busy || !only.length || from > to} onClick={() => sync.mutate(true)}>
            Preview changes
          </Button>
          <Button loading={busy && sync.variables === false} disabled={busy || !previewed} onClick={() => sync.mutate(false)}>
            Sync now
          </Button>
          <span className="text-xs text-muted">
            {busy ? "Fetching from the sites. This takes about 40 seconds…" : previewed ? "Preview is up to date. Sync now applies exactly this." : "Preview first: nothing is written until you sync."}
          </span>
        </div>
      </section>

      {report && <Report report={report} />}

      {/* Browser exports */}
      <section className={cn(card, "flex flex-col gap-4 p-5")}>
        <div>
          <h2 className="text-lg font-semibold">BookMyShow and SortMyScene exports</h2>
          <p className="mt-1 text-sm text-muted">
            These two sites block automated requests, so their events are read in your own browser and uploaded here. Do this before a sync when you want fresh data from
            them. Otherwise the last upload is used.
          </p>
        </div>
        <ol className="ml-5 list-decimal space-y-1 text-sm">
          <li>Copy the export script.</li>
          <li>Open the site&apos;s Nagpur events page, then DevTools → Console (⌥⌘J on a Mac, Ctrl+Shift+J on Windows). Paste the script and press Enter.</li>
          <li>Wait for the download (1–3 minutes for BookMyShow), then upload the file here.</li>
        </ol>
        <div className="flex flex-wrap gap-2">{script && <CopyScript script={script} />}</div>
        <div className="grid gap-3 md:grid-cols-2">
          {(Object.keys(EXPORT_SITES) as ExportSource[]).map((s) => (
            <ExportCard key={s} source={s} info={exports[s]} pending={upload.isPending && upload.variables?.source === s} onFile={(file) => upload.mutate({ source: s, file })} />
          ))}
        </div>
      </section>
    </div>
  );
}

function CopyScript({ script }: { script: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(script);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          toast.error("Couldn't copy. The script is scripts/events/browser-export.js in the repo.");
        }
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? "Copied" : "Copy export script"}
    </Button>
  );
}

function ExportCard({ source, info, pending, onFile }: { source: ExportSource; info: ExportInfo | null; pending: boolean; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const site = EXPORT_SITES[source];
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line-strong p-3">
      <div className="min-w-0 text-sm">
        <b>{site.name}</b>
        <p className="text-xs text-muted">{info ? `${info.events} events · exported ${when(info.crawledAt)}` : "No export uploaded yet"}</p>
        <a href={site.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
          Open Nagpur events <ExternalLink className="size-3" />
        </a>
      </div>
      <input
        ref={ref}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      <Button variant="secondary" size="sm" loading={pending} onClick={() => ref.current?.click()}>
        <Upload className="size-4" />
        Upload
      </Button>
    </div>
  );
}

function Report({ report: r }: { report: SyncReport }) {
  const stats = [
    { label: "New", n: r.added.length },
    { label: "Updated", n: r.updated.length },
    { label: "Removed", n: r.removed.length },
    { label: "Duplicates merged", n: r.duplicates.length },
  ];
  const nothing = !r.added.length && !r.updated.length && !r.removed.length;
  return (
    <section className={cn(card, "flex flex-col gap-5 p-5")} aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{r.dry ? "Preview" : "Synced"}</h2>
        <span className="text-xs text-muted">
          {r.inRange} events in range from the sites · {(r.ms / 1000).toFixed(1)} s{r.dry ? " · nothing written yet" : ""}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl bg-field px-4 py-3">
            <p className="text-2xl font-semibold">{s.n}</p>
            <p className="text-xs text-muted">{s.label}</p>
          </div>
        ))}
      </div>

      <ul className="flex flex-col gap-1 text-sm">
        {r.sources.map((s) => (
          <li key={s.source} className="flex gap-2">
            <span className={cn("w-2 shrink-0 self-center rounded-full", s.status === "ok" ? "h-2 bg-free" : "h-2 bg-urgent")} />
            <b className="w-28 shrink-0">{SOURCES.find((x) => x.id === s.source)?.name}</b>
            <span className="text-muted">{s.status === "ok" ? `${s.events} Nagpur events · ${s.note}` : `Skipped: ${s.note}`}</span>
          </li>
        ))}
      </ul>

      {nothing && <p className="text-sm text-muted">Everything is up to date. {r.dry ? "Syncing now would change nothing." : ""}</p>}

      {r.added.length > 0 && (
        <Group title="New">
          {r.added.map((a) => (
            <Row key={a.url} title={a.title} url={a.url} meta={`${startLabel(a.start)} · ${a.category} · ${SOURCES.find((x) => x.id === a.source)?.name}`} />
          ))}
        </Group>
      )}
      {r.updated.length > 0 && (
        <Group title="Updated">
          {r.updated.map((u) => (
            <Row key={u.url} title={u.title} url={u.url} meta={u.changes.map((c) => CHANGE[c] ?? c).join(", ")} />
          ))}
        </Group>
      )}
      {r.removed.length > 0 && (
        <Group title="Removed">
          {r.removed.map((x) => (
            <Row key={x.url + x.title} title={x.title} url={x.url} meta={x.why === "duplicate" ? "Duplicate of another listing" : x.why === "cancelled" ? "Cancelled by the organiser" : "No longer listed by the site"} />
          ))}
        </Group>
      )}
      {r.duplicates.length > 0 && (
        <Group title="Duplicates (one listing kept)">
          {r.duplicates.map((d) => (
            <li key={d.dropped.url} className="flex flex-col gap-0.5 py-2 text-sm">
              <span>
                Kept <a href={d.kept.url} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">{d.kept.title}</a>
              </span>
              <span className="text-muted">
                Dropped <a href={d.dropped.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{d.dropped.title}</a>
              </span>
              <span className="text-xs text-subtle">{d.reason}</span>
            </li>
          ))}
        </Group>
      )}
      {r.notes.map((n) => (
        <p key={n} className="text-sm text-muted">
          {n}
        </p>
      ))}
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      <ul className="divide-y divide-line">{children}</ul>
    </div>
  );
}

function Row({ title, url, meta }: { title: string; url: string; meta: string }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm">
      <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline">
        {title}
      </a>
      <span className="text-xs text-muted">{meta}</span>
    </li>
  );
}
