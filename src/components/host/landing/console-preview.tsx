"use client";

import { useEffect, useRef, useState } from "react";
import { Banknote } from "lucide-react";

const ROWS = [
  { name: "Aarav S.", what: "Gold · 2 tickets", tag: "Checked in", tone: "bg-free-tint text-free" },
  { name: "Meera K.", what: "Court 2 · 7–8 pm", tag: "Cash at venue", tone: "bg-warn-tint text-warn" },
  { name: "Rohan P.", what: "General · 1 ticket", tag: "Paid", tone: "bg-tint text-brand-ink" },
];

const LIVE = ["New booking · Priya N. · 3 tickets", "Checked in · Kabir M.", "Court 4 booked · 6–7 am", "New follower · Ishaan R.", "Marked paid · Meera K."];

const BARS = [35, 52, 40, 68, 58, 90, 76];

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts from 0 to `to` after `delay` ms. */
function useCount(to: number, delay: number, duration = 1100) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf = 0;
    if (reduced()) {
      raf = requestAnimationFrame(() => setN(to));
      return () => cancelAnimationFrame(raf);
    }
    let t0 = 0;
    const tick = (t: number) => {
      if (!t0) t0 = t;
      const p = Math.min(1, (t - t0) / duration);
      setN(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    const id = setTimeout(() => (raf = requestAnimationFrame(tick)), delay);
    return () => {
      clearTimeout(id);
      cancelAnimationFrame(raf);
    };
  }, [to, delay, duration]);
  return n;
}

/** An illustrative glimpse of the host console: tilts toward the pointer, counts up, and shows a live feed. */
export function ConsolePreview() {
  const card = useRef<HTMLDivElement>(null);
  const bookings = useCount(142, 600);
  const value = useCount(86.4, 650);
  const checked = useCount(91, 700);
  const [live, setLive] = useState(0);

  useEffect(() => {
    if (reduced()) return;
    const id = setInterval(() => {
      if (!document.hidden) setLive((i) => (i + 1) % LIVE.length);
    }, 3200);
    return () => clearInterval(id);
  }, []);

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || reduced() || !card.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    card.current.style.transform = `perspective(1200px) rotateX(${(-y * 7).toFixed(2)}deg) rotateY(${(x * 9).toFixed(2)}deg)`;
  }
  function onLeave() {
    if (card.current) card.current.style.transform = "";
  }

  return (
    <div aria-hidden className="relative mt-10 lg:mt-0" onPointerMove={onMove} onPointerLeave={onLeave}>
      <div ref={card} className="fh-console rounded-[24px] bg-surface p-5 text-ink shadow-2xl shadow-black/30">
        <div className="flex items-center justify-between">
          <p className="font-display text-lg font-bold">This week</p>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-free-tint px-2.5 py-1 text-xs font-bold text-free">
            <span className="fh-live-dot size-1.5 rounded-full bg-free" /> Live
          </span>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {[
            ["Bookings", Math.round(bookings).toString()],
            ["Ticket value", `₹${value.toFixed(1)}k`],
            ["Checked in", `${Math.round(checked)}%`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-ground p-3 transition-colors hover:bg-tint">
              <p className="text-[11px] font-semibold text-muted">{k}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums">{v}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex h-16 items-end gap-1.5">
          {BARS.map((h, i) => (
            <span key={i} className="fh-bar flex-1 rounded-t-md bg-brand/80 hover:bg-brand" style={{ height: `${h}%`, ["--i" as string]: i }} />
          ))}
        </div>
        <div className="mt-4 flex h-9 items-center overflow-hidden rounded-xl bg-feature px-3 text-[13px] font-semibold text-white">
          <span key={live} className="fh-tick truncate">
            {LIVE[live]}
          </span>
        </div>
        <ul className="mt-2 flex flex-col divide-y divide-line">
          {ROWS.map((r, i) => (
            <li key={r.name} className="fh-row flex items-center justify-between gap-3 py-2.5" style={{ ["--i" as string]: i }}>
              <span>
                <span className="block text-sm font-semibold">{r.name}</span>
                <span className="block text-xs text-muted">{r.what}</span>
              </span>
              <span className={`fh-pop rounded-full px-2.5 py-1 text-[11px] font-bold ${r.tone}`} style={{ ["--i" as string]: i }}>
                {r.tag}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="fh-chip absolute -bottom-5 -left-3 flex items-center gap-2.5 rounded-2xl bg-spark px-4 py-3 text-spark-ink shadow-xl sm:-left-6">
        <Banknote className="size-5" />
        <span className="text-sm font-bold">Payout sent · ₹42,180</span>
      </div>
    </div>
  );
}
