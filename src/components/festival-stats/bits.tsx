import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/pricing";

/** Small building blocks for the festival stats screens: plain divs, no chart library. */

export const inr = (v: number) => formatINR(v, { free: "₹0" });
export const pct = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);
export const METHOD_LABEL: Record<string, string> = { online: "Online", cash: "Cash", upi: "UPI", card: "Card", split: "Cash + UPI", pay_later: "Pay later", complimentary: "Complimentary", free: "Free", elsewhere: "Paid where sold" };
/** "6 PM", "12 AM". */
export const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? "PM" : "AM"}`;

export function Section({ title, sub, action, children, className }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-[20px] border border-line bg-surface", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3.5 md:px-5">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {sub && <p className="text-xs text-muted">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A heading inside a section, above one of its blocks. */
export function Sub({ children }: { children: React.ReactNode }) {
  return <h3 className="px-4 pt-4 text-xs font-medium text-muted md:px-5">{children}</h3>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-6 text-sm text-muted md:px-5">{children}</p>;
}

/** Headline number. `progress` (0–100) draws a bar under it. */
export function Tile({ label, value, sub, dark, progress }: { label: string; value: React.ReactNode; sub?: React.ReactNode; dark?: boolean; progress?: number }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1 rounded-2xl border p-4", dark ? "border-feature bg-feature text-white" : "border-line bg-surface")}>
      <p className={cn("truncate text-[13px]", dark ? "text-feature-muted" : "text-muted")}>{label}</p>
      <p className="text-[28px] font-semibold leading-tight tabular-nums">{value}</p>
      {progress !== undefined && <Meter value={progress} className="mt-1" onDark={dark} />}
      {sub && <p className={cn("text-xs", dark ? "text-feature-muted" : "text-muted")}>{sub}</p>}
    </div>
  );
}

export function Meter({ value, className, onDark }: { value: number; className?: string; onDark?: boolean }) {
  return (
    <span className={cn("block h-2 overflow-hidden rounded-full", onDark ? "bg-white/15" : "bg-field", className)} role="img" aria-label={`${value}%`}>
      <span className={cn("block h-full rounded-full", onDark ? "bg-white" : "bg-brand")} style={{ width: `${value}%` }} />
    </span>
  );
}

/**
 * Horizontal bars, one row each: label, bar, exact value. Reads on a phone without hovering.
 * `b` draws a second, neutral bar under the first (e.g. spent under loaded).
 */
export function HBars({ rows, legend }: { rows: { key: string; label: string; a: number; aText: string; b?: number; bText?: string; active?: boolean }[]; legend?: [string, string] }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.a, r.b ?? 0)));
  return (
    <div className="flex flex-col gap-2.5 px-4 py-4 md:px-5">
      {legend && (
        <ul className="flex gap-4 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand" aria-hidden /> {legend[0]}</li>
          <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ink/40" aria-hidden /> {legend[1]}</li>
        </ul>
      )}
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-x-3 text-sm">
            <span className={cn("truncate", r.active ? "font-semibold" : "text-muted")}>{r.label}</span>
            <span className="flex flex-col gap-1" aria-hidden>
              <span className="block h-2.5 rounded-full bg-brand" style={{ width: `${(Math.max(0, r.a) / max) * 100}%`, minWidth: r.a > 0 ? 3 : 0 }} />
              {r.b !== undefined && <span className="block h-2.5 rounded-full bg-ink/40" style={{ width: `${(Math.max(0, r.b) / max) * 100}%`, minWidth: r.b > 0 ? 3 : 0 }} />}
            </span>
            <span className="text-right tabular-nums">
              <b>{r.aText}</b>
              {r.bText !== undefined && <span className="block text-xs text-muted">{r.bText}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Vertical bars for a short series (arrivals by hour), each with its value on top and label below. */
export function VBars({ rows }: { rows: { key: string; label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="flex h-44 items-stretch gap-1 px-4 py-4 md:px-5" aria-label="Bar chart">
      {rows.map((r) => (
        <li key={r.key} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${r.label}: ${r.value}`}>
          <span className="text-[11px] font-semibold tabular-nums">{r.value || ""}</span>
          <span className="block w-full max-w-10 rounded-t-[4px] bg-brand" style={{ height: `${(r.value / max) * 100}%`, minHeight: r.value ? 3 : 1 }} aria-hidden />
          <span className="w-full truncate text-center text-[11px] text-muted">{r.label}</span>
        </li>
      ))}
    </ol>
  );
}

/** One bar split into parts of a whole, with the parts named underneath. */
export function SplitBar({ parts }: { parts: { label: string; value: number; cls: string }[] }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex h-2.5 overflow-hidden rounded-full bg-field" aria-hidden>
        {total > 0 && parts.map((p) => <span key={p.label} className={cn("block h-full", p.cls)} style={{ width: `${(Math.max(0, p.value) / total) * 100}%` }} />)}
      </span>
      <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span className={cn("size-2 rounded-sm", p.cls)} aria-hidden />
            {p.label} <b className="tabular-nums text-ink">{p.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const th = "px-2 py-2.5 text-left text-xs font-medium text-muted first:pl-4 last:pr-4 md:first:pl-5 md:last:pr-5";
export const td = "px-2 py-2.5 first:pl-4 last:pr-4 md:first:pl-5 md:last:pr-5";
export const num = "text-right tabular-nums";
