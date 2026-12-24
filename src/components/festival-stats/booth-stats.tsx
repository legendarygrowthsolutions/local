"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import type { OpsBoothStats } from "@/contracts/festival";
import { api, qs } from "@/lib/api/client";
import { todayIST } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { Empty, HBars, METHOD_LABEL, Section, Tile, VBars, hourLabel, inr, num, td, th } from "./bits";

const REFRESH_MS = 30_000;
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour12: false, timeZone: "Asia/Kolkata" });
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One counter's own stats in the staff portal. What is drawn follows what the counter does: sales, top-ups, people let in. */
export function BoothStatsDashboard({ listingId, boothId }: { listingId: string; boothId: string }) {
  const [day, setDay] = useState<string | null>(null);
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["booth-stats", listingId, boothId, day] as const,
    queryFn: ({ signal }) => api<{ stats: OpsBoothStats; money: boolean }>(`/api/ops/${listingId}/stats/booth${qs({ boothId, day })}`, { signal }),
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });

  if (error && !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isPending || !data) return <Skeleton className="h-[520px] rounded-[20px]" />;
  const { stats: s, money } = data;
  const { type } = s.booth;

  const sells = type === "fnb" || type === "billing" || type === "desk" || s.orders + s.cancelled.orders > 0;
  const topsUp = type === "topup" || s.topups.count > 0;
  const admits = type === "gate" || type === "activity" || s.admits > 0;
  const admitWord = type === "gate" || type === "desk" ? "People let in" : "Tickets used";
  // The one figure the day and hour charts follow.
  const main = type === "gate" || (type === "activity" && !s.byDay.some((d) => d.orders)) ? "admits" : type === "topup" ? "topups" : "orders";
  const none = `Nothing yet${s.day ? " on this day" : ""}.`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label="Day">
          <Chip active={day === null} onClick={() => setDay(null)}>All days</Chip>
          {s.days.map((d) => (
            <Chip key={d.day} active={day === d.day} onClick={() => setDay(d.day)}>
              {d.label}
              {d.day === todayIST() && <span className={cn("rounded px-1 text-[11px] font-semibold", day === d.day ? "bg-on-brand/20" : "bg-tint text-brand-ink")}>Today</span>}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
          <button type="button" onClick={() => refetch()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 font-semibold text-ink hover:border-ink/30" aria-label="Refresh now">
            <RefreshCw className={cn("size-4", isFetching && "animate-spin")} /> Refresh
          </button>
          <span>Updated <span className="tabular-nums">{clock(dataUpdatedAt)}</span></span>
          {error && <span className="font-semibold text-urgent">Couldn&apos;t refresh. Showing the last numbers.</span>}
        </div>
      </div>

      {!money && <p className="rounded-2xl bg-field px-4 py-3 text-sm text-muted">You see counts only. Money is visible to the owner.</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {sells && money && <Tile dark label="Sales" value={inr(s.sales)} sub={[s.gst > 0 && `incl. GST ${inr(s.gst)}`, s.discounts > 0 && `after ${inr(s.discounts)} discounts`].filter(Boolean).join(" · ") || undefined} />}
        {sells && <Tile label="Orders" value={s.orders} />}
        {sells && money && <Tile label="Average order" value={s.orders ? inr(Math.round(s.sales / s.orders)) : "–"} />}
        {topsUp && <Tile label="Top-ups" value={money ? inr(s.topups.amount) : s.topups.count} sub={money ? count(s.topups.count, "top-up") : undefined} />}
        {admits && <Tile label={admitWord} value={s.admits} />}
        {sells && <Tile label="Cancelled" value={money ? inr(s.cancelled.amount) : s.cancelled.orders} sub={money ? count(s.cancelled.orders, "order") : undefined} />}
      </div>

      {sells && (
        <Section title="Items sold" sub={money ? "Cancelled orders left out. Amounts are at listed prices, before discounts." : "Cancelled orders left out"}>
          {s.items.length ? (
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Item</th>
                  <th className={cn(th, "text-right")}>Qty</th>
                  {money && <th className={cn(th, "text-right")}>Amount</th>}
                </tr>
              </thead>
              <tbody>
                {s.items.map((i) => (
                  <tr key={i.name} className="border-t border-line">
                    <td className={cn(td, "font-semibold")}>{i.name}</td>
                    <td className={cn(td, num)}>{i.qty}</td>
                    {money && <td className={cn(td, num)}>{inr(i.amount)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>{none}</Empty>
          )}
        </Section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="By day">
          <HBars
            rows={s.byDay.map((d) => {
              const row = { key: d.day, label: d.label, active: d.day === s.day };
              if (main === "admits") return { ...row, a: d.admits, aText: String(d.admits) };
              if (main === "topups") return { ...row, a: d.topups, aText: money ? inr(d.topups) : "–" };
              return money ? { ...row, a: d.sales, aText: inr(d.sales), bText: count(d.orders, "order") } : { ...row, a: d.orders, aText: String(d.orders) };
            })}
          />
        </Section>
        <Section title={main === "admits" ? `${admitWord}, by hour` : main === "topups" ? "Top-ups by hour" : "Orders by hour"}>
          {s.byHour.some((h) => h[main]) ? <VBars rows={s.byHour.map((h) => ({ key: String(h.hour), label: hourLabel(h.hour), value: h[main] }))} /> : <Empty>{none}</Empty>}
        </Section>
      </div>

      {s.collected && (sells || topsUp) && (
        <Section title="Money taken here" sub="By how it was paid, after cancelled bills">
          {s.collected.length ? <HBars rows={s.collected.map((m) => ({ key: m.method, label: METHOD_LABEL[m.method], active: true, a: m.amount, aText: inr(m.amount) }))} /> : <Empty>{none}</Empty>}
        </Section>
      )}
    </div>
  );
}
