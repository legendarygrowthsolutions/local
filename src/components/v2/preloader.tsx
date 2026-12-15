"use client";

import { useEffect, useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { V2_INTRO_COOKIE } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { ACTIVITIES } from "./activities";
import s from "./v2.module.css";

// Working screens and mid-task links open straight away: the preloader is for people arriving to browse.
const QUIET = /^\/(?:admin|ops|host|book|me|x|login|onboarding|claim|organiser|legal)(?:\/|$)/;

const WORD = "url(/brand/tonite-wordmark-plum.svg) center / contain no-repeat";
const MIN_MS = 1600; // long enough to see a few activities
const MAX_MS = 4500; // never hold a slow page hostage

/**
 * Preloader: the mascot flips through things to do while a loop track fills, then the sheet lifts.
 * Plays on the first guest page of each visit (session cookie), so `firstVisit` comes from the server
 * and the sheet is in the first paint. It waits for the page to finish loading (min/max above).
 * ?debug=true replays it. Reduced motion skips the flipping and lifts straight away.
 */
export function V2Preloader({ firstVisit }: { firstVisit: boolean }) {
  const debug = ["true", "1"].includes(useSearchParams().get("debug")?.toLowerCase() ?? "");
  const quiet = QUIET.test(usePathname());
  const active = debug || (firstVisit && !quiet);
  const [phase, setPhase] = useState<"loading" | "leaving" | "done">("loading");
  const [i, setI] = useState(0);

  useEffect(() => {
    if (!active) return;
    document.cookie = `${V2_INTRO_COOKIE}=1; path=/; samesite=lax`;
    const root = document.documentElement;
    root.style.overflow = "hidden";
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const flip = setInterval(() => setI((n) => (n + 1) % ACTIVITIES.length), 650);
    const loaded = new Promise<void>((r) => (document.readyState === "complete" ? r() : addEventListener("load", () => r(), { once: true })));
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    let live = true;
    Promise.race([Promise.all([loaded, document.fonts.ready, wait(reduce ? 0 : MIN_MS)]), wait(MAX_MS)]).then(() => live && setPhase("leaving"));
    return () => {
      live = false;
      clearInterval(flip);
      root.style.overflow = "";
    };
  }, [active]);

  useEffect(() => {
    if (phase === "done") document.documentElement.style.overflow = "";
    // Backstop in case animationend never fires (e.g. the tab was hidden).
    if (phase === "leaving") {
      const t = setTimeout(() => setPhase("done"), 1500);
      return () => clearTimeout(t);
    }
  }, [phase]);

  if (!active || phase === "done") return null;
  const { label, Scene } = ACTIVITIES[i];
  return (
    <div
      className={cn(s.preloader, phase === "leaving" && s.preloaderOut)}
      role="status"
      aria-label="Loading"
      onAnimationEnd={(e) => e.target === e.currentTarget && e.animationName.includes("preloaderOut") && setPhase("done")}
    >
      <div className="flex w-full max-w-[340px] flex-col items-center px-6">
        <svg viewBox="-60 0 240 160" className="h-[150px] w-auto overflow-visible md:h-[176px]" aria-hidden>
          <Scene key={label} />
        </svg>
        {/* the loop track, filling up */}
        <div className="relative -mt-3 h-12 w-full rounded-full border-2 border-plum bg-cream p-[5px]">
          <div className={cn(s.preloaderFill, phase === "leaving" && s.preloaderFull, "h-full rounded-full bg-tangerine")} />
          <div className="pointer-events-none absolute inset-[9px] rounded-full border-2 border-dashed border-plum/25" />
        </div>
        <p className="mt-5 h-6 text-base font-semibold text-plum/70">
          Finding <span className="text-plum">{label.toLowerCase()}</span> tonight
        </p>
        <span className="mt-8 block h-7 w-[104px] bg-plum" style={{ mask: WORD, WebkitMask: WORD }} aria-hidden />
      </div>
    </div>
  );
}
