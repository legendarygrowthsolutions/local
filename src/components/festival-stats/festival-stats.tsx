"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, Download, RefreshCw } from "lucide-react";
import type { FestivalStatsResult } from "@/services/festival/stats";
import { api, qs } from "@/lib/api/client";
import { todayIST } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { FestivalActivityLog } from "./activity-log";
import { Empty, HBars, METHOD_LABEL, Meter, Section, SplitBar, Sub, Tile, VBars, hourLabel, inr, num, pct, td, th } from "./bits";

type Stats = FestivalStatsResult;
const REFRESH_MS = 15_000;
const KIND_LABEL = { entry: "Entry", addon: "Add-on", pass: "Pass" } as const;
const BOOTH_TYPE: Record<string, string> = { gate: "Gate", desk: "Desk", topup: "Top-up", fnb: "Food & drink", activity: "Activity", billing: "Food billing" };
const EXPORTS: [string, string][] = [["handover", "Staff handover"], ["sales", "Sales"], ["admissions", "Admissions"], ["ledger", "Wallet ledger"], ["food", "Food bills"]];
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour12: false, timeZone: "Asia/Kolkata" });

/**
 * The live dashboard for one festival, shared by the host console and the staff portal.
 *
 * - `endpoint` answers `{ stats, money }` for `?day=`; it is polled every 15 seconds.
 * - `money: false` (host managers) means the rupee figures were removed by the server: the money
 *   tiles, columns and sections are not drawn at all, rather than shown as ₹0.
 * - `exportBase` (host console only) adds the CSV downloads; ledger and handover are owner-only.
 * - `auditEndpoint` (host console only) adds the activity log under the dashboard.
 * Props are plain strings so a server page can render this directly.
 */
export function FestivalStatsDashboard({ endpoint, exportBase, auditEndpoint }: { endpoint: string; exportBase?: string; auditEndpoint?: string }) {
  const [day, setDay] = useState<string | null>(null);
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["festival-stats", endpoint, day] as const,
    queryFn: ({ signal }) => api<{ stats: Stats; money: boolean }>(`${endpoint}${qs({ day })}`, { signal }),
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
  });

  if (error && !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isPending || !data) return <Skeleton className="h-[520px] rounded-[20px]" />;
  const { stats: s, money } = data;
  const quiet = s.sales.orders === 0 && s.gate.admitted === 0 && s.wallet.cardsIssued === 0 && !s.foodCounter?.bills;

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
          <span aria-live="polite">
            Updated <span className="tabular-nums">{clock(dataUpdatedAt)}</span> · refreshes every 15 s
          </span>
          {error && <span className="font-semibold text-urgent">Couldn&apos;t refresh. Showing the last numbers.</span>}
          {exportBase && (
            <span className="flex flex-wrap items-center gap-2 md:ml-auto">
              {EXPORTS.filter(([what]) => money || (what !== "ledger" && what !== "handover" && what !== "food")).map(([what, label]) => (
                <a key={what} download href={`${exportBase}${qs({ what, day })}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 font-semibold text-ink hover:border-ink/30">
                  <Download className="size-4" /> {label}
                </a>
              ))}
            </span>
          )}
        </div>
      </div>

      {quiet && (
        <p className="rounded-2xl border border-dashed border-line-strong bg-surface px-4 py-4 text-sm text-muted">
          <b className="text-ink">Nothing here yet{day ? " for this day" : ""}.</b> Ticket sales show up as people book. Arrivals, card top-ups, stall sales and the staff handover fill in once the gates open and staff start using the staff portal.
        </p>
      )}
      {!money && <p className="rounded-2xl bg-field px-4 py-3 text-sm text-muted">You see counts only. Money is visible to the owner.</p>}

      <Tiles s={s} money={money} />
      <Sales s={s} money={money} />
      <Gate s={s} />
      <Addons s={s} />
      {money && s.foodCounter && <FoodCounter s={s} />}
      {money && (walletUsed(s) || !s.foodCounter) && <Wallet s={s} />}
      <Booths s={s} money={money} />
      {money && <Handover s={s} />}
      {auditEndpoint && <FestivalActivityLog endpoint={auditEndpoint} day={day} days={s.days} />}
    </div>
  );
}

/** Tap cards were used at this event (or in this day's figures). An event billing food at a counter with no cards shows no wallet figures. */
const walletUsed = (s: Stats) => s.wallet.cardsIssued > 0 || s.wallet.loaded > 0 || s.wallet.complimentary > 0 || s.wallet.spent > 0 || s.wallet.unspent > 0;

function FoodCounter({ s }: { s: Stats }) {
  const f = s.foodCounter!;
  const kept = f.bills - f.cancelled;
  return (
    <Section title="Food billing counter" sub="Food and drinks billed at the counter for every stall, paid in cash, UPI or card. Each stall's share is under Booths.">
      {f.bills ? (
        <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-line">
          <div>
            <Sub>Collected, by how it was paid</Sub>
            <table className="mt-2 w-full text-sm">
              <tbody>
                {f.byMethod.map((m) => (
                  <tr key={m.method} className="border-t border-line first:border-0">
                    <td className={td}>{METHOD_LABEL[m.method] ?? m.method}<span className="text-muted"> · {m.count} bill{m.count === 1 ? "" : "s"}</span></td>
                    <td className={cn(td, num, "font-semibold")}>{inr(m.amount)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line-strong font-semibold">
                  <td className={td}>Total, after cancelled bills</td>
                  <td className={cn(td, num)}>{inr(f.revenue)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-4 text-sm md:px-5">
            {([["Bills", String(f.bills)], ["Cancelled bills", String(f.cancelled)], ["Discounts given", inr(f.discounts)], ["GST in the total", inr(f.gst)], ["Average bill", kept > 0 ? inr(Math.round(f.revenue / kept)) : "–"]] as [string, string][]).map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted">{k}</dt>
                <dd className="text-lg font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <Empty>No food bills{s.day ? " on this day" : ""} yet.</Empty>
      )}
    </Section>
  );
}

function Tiles({ s, money }: { s: Stats; money: boolean }) {
  const wallet = walletUsed(s) || !s.foodCounter;
  // With "All days" picked during the event, the gate tile still answers "how many are in today".
  const today = s.day === null ? s.gate.byDay.find((d) => d.day === todayIST()) : undefined;
  const gate = today ?? s.gate;
  const gateLabel = today || s.day === todayIST() ? "People in today" : s.day ? "People in" : "People in, all days";
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {money && <Tile dark label="Ticket revenue" value={inr(s.sales.revenue)} sub={`${inr(s.sales.online)} online · ${inr(s.sales.counter)} counter${s.sales.imported ? ` · ${inr(s.sales.imported)} imported` : ""}`} />}
      <Tile label={gateLabel} value={<>{gate.admitted}<span className="text-base font-medium text-muted"> / {gate.expected}</span></>} progress={pct(gate.admitted, gate.expected)} sub={gate.expected ? `${pct(gate.admitted, gate.expected)}% of those expected` : "No one expected yet"} />
      {!money && <Tile label="Orders" value={s.sales.orders} sub="Confirmed bookings" />}
      {money && s.foodCounter && <Tile label="Food counter sales" value={inr(s.foodCounter.revenue)} sub={`${s.foodCounter.bills - s.foodCounter.cancelled} bill${s.foodCounter.bills - s.foodCounter.cancelled === 1 ? "" : "s"}${s.foodCounter.discounts ? ` · ${inr(s.foodCounter.discounts)} discounts` : ""}`} />}
      {!money && s.foodCounter && <Tile label="Food bills" value={s.foodCounter.bills - s.foodCounter.cancelled} sub="At the billing counter" />}
      {money && wallet && <Tile label="Wallet loaded" value={inr(s.wallet.loaded)} sub={s.wallet.complimentary ? `+ ${inr(s.wallet.complimentary)} complimentary` : "Paid top-ups"} />}
      {money && wallet && <Tile label="Wallet spent" value={inr(s.wallet.spent - s.wallet.refunded)} sub={s.wallet.refunded ? `after ${inr(s.wallet.refunded)} refunded` : "At the stalls"} />}
      {money && wallet && <Tile label="Unspent balance" value={inr(s.wallet.unspent)} sub={s.day ? "On cards at the end of this day · forfeited after the event" : "Forfeited after the event"} />}
      {wallet && <Tile label="Cards issued" value={s.wallet.cardsIssued} sub={money && s.wallet.cardFees ? `${inr(s.wallet.cardFees)} in card fees` : undefined} />}
    </div>
  );
}

function Sales({ s, money }: { s: Stats; money: boolean }) {
  const sold = s.sales.byItem.length > 0;
  // Sold on other sites and imported from a sheet: a column of its own, only at an event that has some.
  const imported = money && s.sales.imported > 0;
  return (
    <Section title="Sales" sub={s.day ? "Tickets and add-ons for this day. Passes cover every day, so they are under All days." : `${s.sales.orders} order${s.sales.orders === 1 ? "" : "s"}, by ticket value`}>
      {sold ? (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr>
                <th className={th}>Item</th>
                <th className={cn(th, "text-right")}>Qty</th>
                {money && <th className={cn(th, "text-right")}>Revenue</th>}
                {money && <th className={cn(th, "text-right")}>Online</th>}
                {money && <th className={cn(th, "text-right")}>Counter</th>}
                {imported && <th className={cn(th, "text-right")}>Imported</th>}
              </tr>
            </thead>
            <tbody>
              {s.sales.byItem.map((i) => (
                <tr key={`${i.kind}:${i.itemKey}:${i.name}`} className="border-t border-line">
                  <td className={td}>
                    <b>{i.name}</b> <span className="ml-1 rounded bg-field px-1.5 py-0.5 text-[11px] font-medium text-muted">{KIND_LABEL[i.kind]}</span>
                  </td>
                  <td className={cn(td, num)}>{i.qty}</td>
                  {money && <td className={cn(td, num, "font-semibold")}>{inr(i.revenue)}</td>}
                  {money && <td className={cn(td, num, "text-muted")}>{inr(i.online)}</td>}
                  {money && <td className={cn(td, num, "text-muted")}>{inr(i.counter)}</td>}
                  {imported && <td className={cn(td, num, "text-muted")}>{inr(i.imported)}</td>}
                </tr>
              ))}
            </tbody>
            {money && (
              <tfoot>
                <tr className="border-t border-line-strong font-semibold">
                  <td className={td}>Total</td>
                  <td className={cn(td, num)}>{s.sales.byItem.reduce((n, i) => n + i.qty, 0)}</td>
                  <td className={cn(td, num)}>{inr(s.sales.revenue)}</td>
                  <td className={cn(td, num)}>{inr(s.sales.online)}</td>
                  <td className={cn(td, num)}>{inr(s.sales.counter)}</td>
                  {imported && <td className={cn(td, num)}>{inr(s.sales.imported)}</td>}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <Empty>No tickets sold yet{s.day ? " for this day" : ""}. Entry, add-ons and passes appear here as soon as a booking is confirmed, online or at the counter.</Empty>
      )}
      <div className="grid border-t border-line lg:grid-cols-2 lg:divide-x lg:divide-line">
        <div>
          <Sub>By day</Sub>
          <HBars rows={s.sales.byDay.map((d) => ({ key: d.day, label: d.label, active: d.day === s.day, a: money ? d.revenue : d.orders, aText: money ? inr(d.revenue) : String(d.orders), bText: money ? `${d.orders} order${d.orders === 1 ? "" : "s"}` : undefined }))} />
        </div>
        <div className="border-t border-line lg:border-t-0">
          <Sub>By payment method</Sub>
          {s.sales.byMethod.length ? (
            <HBars rows={s.sales.byMethod.map((m) => ({ key: m.method, label: METHOD_LABEL[m.method] ?? m.method, active: true, a: money ? m.amount : m.count, aText: money ? inr(m.amount) : String(m.count), bText: money ? `${m.count} order${m.count === 1 ? "" : "s"}` : undefined }))} />
          ) : (
            <Empty>Shows how people paid: online, or cash, UPI and card at the counter.</Empty>
          )}
        </div>
      </div>
      {s.sales.passTiers.length > 0 && (
        <div className="border-t border-line pb-4">
          <Sub>Pass tiers, whole event</Sub>
          <ul className="flex flex-col gap-3 px-4 pt-3 md:px-5">
            {s.sales.passTiers.map((t) => (
              <li key={t.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
                <span className="truncate font-semibold">{t.name}</span>
                <span className="tabular-nums">
                  <b>{t.sold}</b> <span className="text-muted">sold of {t.qty}</span>
                </span>
                <Meter value={pct(t.sold, t.qty)} className="col-span-2" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

function Gate({ s }: { s: Stats }) {
  return (
    <Section title="Gate" sub="Admitted against everyone holding entry for the day, pass holders included">
      <ul className="flex flex-col gap-3 px-4 py-4 md:px-5">
        {s.gate.byDay.map((d) => (
          <li key={d.day} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-x-3 text-sm">
            <span className={cn("truncate", d.day === s.day ? "font-semibold" : "text-muted")}>{d.label}</span>
            <Meter value={pct(d.admitted, d.expected)} />
            <span className="tabular-nums">
              <b>{d.admitted}</b> <span className="text-muted">/ {d.expected}</span>
            </span>
          </li>
        ))}
        {s.gate.byDay.length === 0 && <li className="text-sm text-muted">Add the event&apos;s days to see who is expected.</li>}
      </ul>
      {(s.gate.loadedOnCards ?? 0) + (s.gate.byCard ?? 0) > 0 && (
        <p className="border-t border-line px-4 py-3 text-xs text-muted md:px-5">
          Entry on tap cards{s.day ? "" : ", all days"}: <b className="text-ink">{s.gate.loadedOnCards ?? 0}</b> put on cards, <b className="text-ink">{s.gate.byCard ?? 0}</b> let in by a tap (part of those admitted above).
        </p>
      )}
      <div className="border-t border-line">
        <Sub>Arrivals by hour{s.day ? "" : ", all days"}</Sub>
        {s.gate.byHour.length ? <VBars rows={s.gate.byHour.map((h) => ({ key: String(h.hour), label: hourLabel(h.hour), value: h.admitted }))} /> : <Empty>No one has been admitted yet{s.day ? " on this day" : ""}. Each scan or card tap at the gate adds to the hour it happened in.</Empty>}
      </div>
    </Section>
  );
}

function Addons({ s }: { s: Stats }) {
  const rows = s.addons.filter((a) => a.sold > 0);
  const onCards = new Map(s.extras.cardCredits.map((c) => [`${c.itemKey}:${c.label}`, c]));
  return (
    <Section title="Add-ons" sub={s.day ? "Bought for this day. Credits that come with a pass work on any day, so they are under All days." : "What was sold, and where each unit is now"}>
      {rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((a) => {
            const c = onCards.get(`${a.itemKey}:${a.label}`);
            return (
              <li key={`${a.itemKey}:${a.label}`} className="flex flex-col gap-2 px-4 py-3.5 md:px-5">
                <p className="flex items-baseline justify-between gap-3 text-sm">
                  <b>{a.label}</b>
                  <span className="tabular-nums">
                    <b>{a.sold}</b> <span className="text-muted">sold</span>
                  </span>
                </p>
                <SplitBar parts={[{ label: "Moved to cards", value: a.loadedToCards, cls: "bg-brand" }, { label: "Used from the ticket", value: a.used, cls: "bg-brand-soft" }, { label: "Not used yet", value: a.unused, cls: "bg-ink/40" }]} />
                {c && (c.used > 0 || c.left > 0) && (
                  <p className="text-xs text-muted">
                    On cards: <b className="text-ink">{c.used}</b> used at the booth, <b className="text-ink">{c.left}</b> still on cards.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>No add-ons sold yet{s.day ? " for this day" : ""}. Each one will show how many were sold, moved onto tap cards, used, and still unused.</Empty>
      )}
    </Section>
  );
}

function Wallet({ s }: { s: Stats }) {
  const w = s.wallet;
  const active = w.cardsIssued > 0 || w.loaded > 0 || w.complimentary > 0 || w.spent > 0;
  const paid = w.byMethod.filter((m) => m.method !== "complimentary");
  const facts: [string, string, string?][] = [
    ["Spent at stalls", inr(w.spent)],
    ["Refunded to cards", inr(w.refunded)],
    ...(s.extras.adjustments ? ([["Manual adjustments", `${s.extras.adjustments > 0 ? "+" : "−"}${inr(Math.abs(s.extras.adjustments))}`]] as [string, string][]) : []),
    ["Unspent on cards", inr(w.unspent), s.day ? "At the end of this day. Forfeited after the event." : "Forfeited after the event."],
    ["Card fees collected", inr(w.cardFees)],
  ];
  return (
    <Section title="Wallet" sub="Tap cards: money loaded, spent and left over">
      {active ? (
        <>
          <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-line">
            <div>
              <Sub>Loaded, by how it was paid</Sub>
              <table className="mt-2 w-full text-sm">
                <tbody>
                  {paid.map((m) => (
                    <tr key={m.method} className="border-t border-line first:border-0">
                      <td className={td}>{METHOD_LABEL[m.method] ?? m.method}</td>
                      <td className={cn(td, num, "text-muted")}>{m.count} top-up{m.count === 1 ? "" : "s"}</td>
                      <td className={cn(td, num, "font-semibold")}>{inr(m.amount)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-line-strong font-semibold">
                    <td className={td}>Money loaded</td>
                    <td className={cn(td, num)}>{paid.reduce((n, m) => n + m.count, 0)}</td>
                    <td className={cn(td, num)}>{inr(w.loaded)}</td>
                  </tr>
                  <tr className="border-t border-line text-muted">
                    <td className={td}>
                      Complimentary <span className="ml-1 rounded bg-warn-tint px-1.5 py-0.5 text-[11px] font-semibold text-warn">not money</span>
                    </td>
                    <td className={cn(td, num)}>{w.byMethod.find((m) => m.method === "complimentary")?.count ?? 0}</td>
                    <td className={cn(td, num)}>{inr(w.complimentary)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <dl className="border-t border-line lg:border-t-0">
              {facts.map(([k, v, note]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 border-t border-line px-4 py-2.5 text-sm first:border-0 md:px-5">
                  <dt>
                    {k}
                    {note && <span className="block text-xs text-muted">{note}</span>}
                  </dt>
                  <dd className="font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="border-t border-line">
            <Sub>Loaded and spent, by day</Sub>
            <HBars legend={["Loaded", "Spent"]} rows={w.byDay.map((d) => ({ key: d.day, label: d.label, active: d.day === s.day, a: d.loaded, aText: inr(d.loaded), b: d.spent, bText: inr(d.spent) }))} />
          </div>
        </>
      ) : (
        <Empty>No tap cards yet{s.day ? " on this day" : ""}. Once the help desk issues cards you will see money loaded by cash, UPI and card, what was spent at the stalls, refunds, and what is still sitting on cards.</Empty>
      )}
    </Section>
  );
}

function Booths({ s, money }: { s: Stats; money: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!s.booths.length)
    return (
      <Section title="Booths">
        <Empty>No booths set up. Add gates, desks, top-up counters and stalls in Event tools to see what each one did.</Empty>
      </Section>
    );
  const cols = money ? 6 : 4;
  return (
    <Section title="Booths" sub="Tap a stall to see what sold">
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[460px] text-sm">
          <thead>
            <tr>
              <th className={th}>Booth</th>
              <th className={cn(th, "text-right")}>Charges</th>
              {money && <th className={cn(th, "text-right")}>Revenue</th>}
              {money && <th className={cn(th, "text-right")}>Top-ups</th>}
              <th className={cn(th, "text-right")}>Admits / uses</th>
              <th className={th}><span className="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            {s.booths.map((b) => {
              const key = b.boothId || "none";
              const can = b.topItems.length > 0;
              const isOpen = open === key && can;
              return (
                <BoothRows key={key} cols={cols} open={isOpen} items={b.topItems} money={money}>
                  <td className={td}>
                    <b>{b.name}</b> <span className="ml-1 text-xs text-muted">{BOOTH_TYPE[b.type] ?? b.type}</span>
                    {(b.vendorName || b.gstin) && <span className="block text-xs text-muted">{[b.vendorName, b.gstin && `GSTIN ${b.gstin}`].filter(Boolean).join(" · ")}</span>}
                  </td>
                  <td className={cn(td, num)}>{b.charges || <span className="text-subtle">0</span>}</td>
                  {money && <td className={cn(td, num, "font-semibold")}>{b.revenue ? inr(b.revenue) : <span className="font-normal text-subtle">₹0</span>}{b.gst > 0 && <span className="block text-xs font-normal text-muted">incl. GST {inr(b.gst)}</span>}{b.discounts > 0 && <span className="block text-xs font-normal text-muted">after {inr(b.discounts)} discounts</span>}</td>}
                  {money && <td className={cn(td, num)}>{b.topups ? inr(b.topups) : <span className="text-subtle">₹0</span>}</td>}
                  <td className={cn(td, num)}>{b.admits || <span className="text-subtle">0</span>}</td>
                  <td className={cn(td, "w-10 text-right")}>
                    {can && (
                      <button type="button" onClick={() => setOpen(isOpen ? null : key)} aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} top items at ${b.name}`} className="grid size-9 place-items-center rounded-full hover:bg-field">
                        <ChevronDown className={cn("size-4 transition-transform", isOpen && "rotate-180")} />
                      </button>
                    )}
                  </td>
                </BoothRows>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function BoothRows({ children, open, items, cols, money }: { children: React.ReactNode; open: boolean; items: Stats["booths"][number]["topItems"]; cols: number; money: boolean }) {
  return (
    <>
      <tr className="border-t border-line">{children}</tr>
      {open && (
        <tr className="bg-field/50">
          <td colSpan={cols} className="px-4 py-3 md:px-5">
            <p className="mb-1.5 text-xs font-medium text-muted">Top items</p>
            <ul className="flex flex-col gap-1 text-sm">
              {items.map((i) => (
                <li key={i.name} className="flex justify-between gap-3">
                  <span>
                    <span className="tabular-nums text-muted">{i.qty} ×</span> {i.name}
                  </span>
                  {money && <span className="tabular-nums">{inr(i.revenue)}</span>}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

function Handover({ s }: { s: Stats }) {
  const rows = s.operators;
  const total = (f: (o: Stats["operators"][number]) => number) => Math.round(rows.reduce((n, o) => n + f(o) * 100, 0)) / 100;
  const food = rows.some((o) => o.foodSales !== undefined);
  return (
    <Section title="Staff handover" sub={s.day ? "What each person collected on this day. Use it to count cash at shift end." : "What each person collected over the whole event. Pick a day to settle a shift."}>
      {rows.length ? (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className={th}>Staff · booth</th>
                <th className={cn(th, "text-right")}>Cash</th>
                <th className={cn(th, "text-right")}>UPI</th>
                <th className={cn(th, "text-right")}>Card</th>
                <th className={cn(th, "text-right")}>Total</th>
                <th className={cn(th, "text-right")}>Complimentary</th>
                <th className={cn(th, "text-right")}>Counter sales</th>
                {food && <th className={cn(th, "text-right")}>Food bills</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={`${o.operatorId}|${o.boothId ?? ""}`} className="border-t border-line">
                  <td className={td}>
                    <b>{o.operatorName ?? "Unnamed staff"}</b>
                    <span className="block text-xs text-muted">{o.boothName ?? "No booth"} · {o.count} transaction{o.count === 1 ? "" : "s"}</span>
                  </td>
                  <td className={cn(td, num, "font-semibold")}>{inr(o.cash)}</td>
                  <td className={cn(td, num)}>{inr(o.upi)}</td>
                  <td className={cn(td, num)}>{inr(o.card)}</td>
                  <td className={cn(td, num, "font-semibold")}>{inr(Math.round((o.cash + o.upi + o.card) * 100) / 100)}</td>
                  <td className={cn(td, num, "text-muted")}>{inr(o.complimentary)}</td>
                  <td className={cn(td, num, "text-muted")}>{inr(o.counterSales)}</td>
                  {food && <td className={cn(td, num, "text-muted")}>{inr(o.foodSales ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong font-semibold">
                <td className={td}>Total</td>
                <td className={cn(td, num)}>{inr(total((o) => o.cash))}</td>
                <td className={cn(td, num)}>{inr(total((o) => o.upi))}</td>
                <td className={cn(td, num)}>{inr(total((o) => o.card))}</td>
                <td className={cn(td, num)}>{inr(total((o) => o.cash + o.upi + o.card))}</td>
                <td className={cn(td, num)}>{inr(total((o) => o.complimentary))}</td>
                <td className={cn(td, num)}>{inr(total((o) => o.counterSales))}</td>
                {food && <td className={cn(td, num)}>{inr(total((o) => o.foodSales ?? 0))}</td>}
              </tr>
            </tfoot>
          </table>
          <p className="px-4 py-3 text-xs text-muted md:px-5">Cash, UPI and card include top-ups, card fees and tickets sold at the counter. Counter sales shows how much of that was tickets.{food ? " Food bills shows how much was food billed at the billing counter, after cancelled bills." : ""} Complimentary top-ups and tickets given free are not money and are not in the total.</p>
        </div>
      ) : (
        <Empty>No money collected yet{s.day ? " on this day" : ""}. Each staff member&apos;s cash, UPI and card takings appear here, per booth, as they top up cards and sell at the counter.</Empty>
      )}
    </Section>
  );
}
