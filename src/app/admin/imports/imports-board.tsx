"use client";

import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { api } from "@/lib/api/client";
import type { ImportRun } from "@/repositories/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { urlId } from "@/lib/url-id";

const card = "rounded-2xl border border-line bg-surface";

export const RUN_STATUS: Record<ImportRun["status"], { label: string; cls: string }> = {
  queued: { label: "Queued", cls: "bg-field text-muted" },
  running: { label: "Fetching", cls: "bg-tint text-brand-ink" },
  done: { label: "Ready to review", cls: "bg-free-tint text-free" },
  failed: { label: "Failed", cls: "bg-danger-tint text-danger" },
};

const STEP: Record<string, string> = { queued: "Waiting to start", listing: "Finding venues", venues: "Venues and courts", events: "Scanning tournaments", done: "Done" };

export function progressLabel(run: Pick<ImportRun, "status" | "progress">) {
  const p = run.progress;
  if (!p || run.status === "done" || run.status === "failed") return null;
  return `${STEP[p.step] ?? p.step}${p.total ? ` · ${p.done}/${p.total}` : ""}`;
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";

const isActive = (r: ImportRun) => r.status === "queued" || r.status === "running";

export function ImportsBoard({
  cities,
  cityNames,
  userNames,
  initialRuns,
}: {
  cities: { id: string; name: string }[];
  cityNames: Record<string, string>;
  userNames: Record<string, string>;
  initialRuns: ImportRun[];
}) {
  // Poll every 2 s while any run is queued or running.
  const runs = useQuery({
    queryKey: ["admin-imports"],
    queryFn: () => api<{ runs: ImportRun[] }>("/api/admin/imports").then((r) => r.runs),
    initialData: initialRuns,
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 2000 : false),
  });
  const list = runs.data ?? [];

  const start = useMutation({
    mutationFn: (cityId: string) => api<{ run: ImportRun }>("/api/admin/imports", { body: { source: "khelomore", cityId } }),
    onSuccess: () => {
      toast.success("Fetch started. It takes a few minutes; you can leave this page.");
      void runs.refetch();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="flex flex-col gap-6">
      <section className={cn(card, "flex flex-col gap-3 p-5")}>
        <div>
          <h2 className="text-lg font-semibold">KheloMore sports venues</h2>
          <p className="text-sm text-muted">Venues, courts, opening hours and hourly prices (weekday and weekend slot grids), plus tournaments. Nothing changes until you apply rows from a finished fetch.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {cities.map((c) => {
            const running = list.some((r) => r.cityId === c.id && isActive(r));
            return (
              <Button key={c.id} size="sm" variant="secondary" disabled={running || start.isPending} loading={start.isPending && start.variables === c.id} onClick={() => start.mutate(c.id)}>
                <Download className="size-4" /> {running ? `${c.name}: fetching…` : `Fetch latest from KheloMore · ${c.name}`}
              </Button>
            );
          })}
          {!cities.length && <p className="text-sm text-muted">No live cities.</p>}
        </div>
      </section>

      <section className={cn(card, "overflow-x-auto")}>
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-line text-left text-xs font-medium text-muted">
            <tr>
              <th className="px-4 py-3">Started</th>
              <th className="px-4 py-3">Source · city</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Fetched</th>
              <th className="px-4 py-3">Applied</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const s = RUN_STATUS[r.status];
              const fetched = r.summary?.fetched as { venues: number; events: number; failures: number } | undefined;
              const applies = (r.summary?.applies as unknown[] | undefined)?.length ?? 0;
              const prog = progressLabel(r);
              return (
                <tr key={r.id} className="border-b border-line last:border-0 align-top">
                  <td className="px-4 py-3">
                    {when(r.startedAt)}
                    <span className="block text-xs text-muted">{r.startedBy ? (userNames[r.startedBy] ?? "admin") : "—"}</span>
                  </td>
                  <td className="px-4 py-3">KheloMore · {cityNames[r.cityId] ?? r.cityId}</td>
                  <td className="px-4 py-3">
                    <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", s.cls)}>{s.label}</span>
                    {prog && <span className="mt-1 block text-xs text-muted">{prog}</span>}
                    {r.error && <span className="mt-1 block max-w-xs text-xs text-danger">{r.error}</span>}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {fetched ? `${fetched.venues} venues · ${fetched.events} events${fetched.failures ? ` · ${fetched.failures} failed requests` : ""}` : "—"}
                    {r.finishedAt && <span className="block text-muted">finished {when(r.finishedAt)}</span>}
                  </td>
                  <td className="px-4 py-3 text-xs">{applies ? `${applies}×` : "—"}</td>
                  <td className="px-4 py-3 text-right">
                    {r.status === "done" && (
                      <Link href={`/admin/imports/${urlId(r.id)}`} className="font-semibold text-brand hover:underline">
                        Review
                      </Link>
                    )}
                  </td>
                </tr>
              );
            })}
            {!list.length && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  No fetches yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
