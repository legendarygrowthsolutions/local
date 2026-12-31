"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { KITES, Patang } from "./kite-art";
import s from "./kite.module.css";

/** A kite on its string that climbs as the page scrolls. Tap it to cut the string; another one goes up. */
export function KiteFight({ className }: { className?: string }) {
  const [cuts, setCuts] = useState(0);
  const [falling, setFalling] = useState(false);
  useEffect(() => {
    if (!falling) return;
    const t = setTimeout(() => {
      setCuts((n) => n + 1);
      setFalling(false);
    }, 1500);
    return () => clearTimeout(t);
  }, [falling]);
  const total = cuts + (falling ? 1 : 0);
  return (
    <div className={cn("relative", s.fight, className)}>
      <button type="button" onClick={() => setFalling(true)} aria-label="Cut the kite's string" className="block h-full w-full cursor-pointer rounded-3xl">
        <svg aria-hidden viewBox="0 0 380 380" className="mx-auto h-full max-w-full overflow-visible">
          <g className={s.climb}>
            <g className={s.line}>
              <path className={cn(s.string, falling && s.snapped)} d="M62 322Q196 262 268 100" fill="none" stroke="var(--color-ink)" strokeWidth="1.5" />
              <g transform="translate(218 50) rotate(20 50 50)">
                <g key={cuts} className={cn(s.flyer, falling ? s.fall : cuts > 0 && s.launch)}>
                  <Patang colors={KITES[cuts % KITES.length]} line="var(--kite-line)" />
                </g>
              </g>
            </g>
          </g>
          {/* The firki (spool) */}
          <g stroke="var(--kite-line)" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" transform="rotate(-24 62 322)">
            <path d="M12 322H112" strokeWidth="7" />
            <rect x="38" y="306" width="48" height="32" fill="#e6397f" />
            <path d="M46 306v32M54 306v32M62 306v32M70 306v32M78 306v32" strokeWidth="1.5" stroke="#fff0d9" />
            <rect x="30" y="298" width="9" height="48" rx="3" fill="#f4d06f" />
            <rect x="85" y="298" width="9" height="48" rx="3" fill="#f4d06f" />
          </g>
        </svg>
      </button>
      {falling && (
        <p aria-hidden className={cn("pointer-events-none absolute left-[14%] top-[22%] rounded-xl border-2 border-[#470937] bg-[#f4d06f] px-3 py-1.5 text-lg font-semibold text-[#470937]", s.shout)}>
          Wo kaata!
        </p>
      )}
      <p aria-live="polite" className="pointer-events-none absolute bottom-2 right-3 text-[13px] text-muted">
        {total === 0 ? "Tap to cut the string" : `${total} ${total === 1 ? "kite" : "kites"} cut`}
      </p>
    </div>
  );
}
