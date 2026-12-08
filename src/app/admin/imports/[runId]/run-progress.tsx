"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { ImportRun } from "@/repositories/types";
import { cn } from "@/lib/utils";
import { progressLabel, RUN_STATUS } from "../imports-board";

/** Polls the run until it finishes, then reloads the page to show the review. */
export function RunProgress({ initial }: { initial: ImportRun }) {
  const router = useRouter();
  const active = initial.status === "queued" || initial.status === "running";
  const q = useQuery({
    queryKey: ["admin-import", initial.id],
    queryFn: () => api<{ run: ImportRun }>(`/api/admin/imports/${initial.id}`).then((r) => r.run),
    initialData: initial,
    refetchInterval: (query) => (query.state.data && (query.state.data.status === "queued" || query.state.data.status === "running") ? 2000 : false),
    enabled: active,
  });
  const run = q.data ?? initial;
  useEffect(() => {
    if (active && run.status !== initial.status && (run.status === "done" || run.status === "failed")) router.refresh();
  }, [active, run.status, initial.status, router]);
  const s = RUN_STATUS[run.status];
  const p = run.progress;
  const pct = p && p.total ? Math.round((p.done / p.total) * 100) : null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[#e6e6e1] bg-surface p-5">
      <p className="flex items-center gap-2">
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", s.cls)}>{s.label}</span>
        <span className="text-sm text-muted">{progressLabel(run)}</span>
      </p>
      {pct !== null && (
        <div className="h-2 overflow-hidden rounded-full bg-[#efefea]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-brand transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
      {run.error && <p className="text-sm text-danger">{run.error}</p>}
    </div>
  );
}
