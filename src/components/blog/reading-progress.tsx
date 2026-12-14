"use client";

import { useEffect, useRef, useState } from "react";

const MILESTONES = [25, 50, 75, 100] as const;

function send(postId: string, depth: number) {
  // keepalive lets the last milestone through when the reader navigates away.
  fetch("/api/blog/depth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ postId, depth }), keepalive: true }).catch(() => {});
}

/**
 * Reading progress bar pinned to the top of the viewport, plus scroll-depth tracking: a view when
 * the post opens, then each of 25 / 50 / 75 / 100% of the article (`#post-body`) the first time the
 * reader's viewport bottom passes it. Each is sent once per post per browser session.
 */
export function ReadingProgress({ postId, targetId = "post-body" }: { postId: string; targetId?: string }) {
  const [pct, setPct] = useState(0);
  const sent = useRef<Set<number>>(new Set());

  useEffect(() => {
    const key = `blog-depth:${postId}`;
    try {
      sent.current = new Set(JSON.parse(sessionStorage.getItem(key) ?? "[]"));
    } catch {
      sent.current = new Set();
    }
    const mark = (d: number) => {
      if (sent.current.has(d)) return;
      sent.current.add(d);
      try {
        sessionStorage.setItem(key, JSON.stringify([...sent.current]));
      } catch {}
      send(postId, d);
    };
    mark(0);

    let frame = 0;
    const measure = () => {
      frame = 0;
      const el = document.getElementById(targetId);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // Bar: how much of the article has scrolled past the top. Depth: how much has been on screen.
      const bar = r.height <= vh ? (r.top <= 0 ? 1 : 0) : Math.min(1, Math.max(0, -r.top / (r.height - vh)));
      const seen = Math.min(1, Math.max(0, (vh - r.top) / r.height));
      setPct(Math.round(bar * 1000) / 10);
      for (const m of MILESTONES) if (seen * 100 >= m - 0.5) mark(m);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [postId, targetId]);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1 bg-transparent" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <div className="h-full origin-left bg-brand transition-transform duration-100 ease-out" style={{ transform: `scaleX(${pct / 100})` }} />
    </div>
  );
}
