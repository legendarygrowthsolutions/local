"use client";

import { useEffect, useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { V2_INTRO_COOKIE } from "@/lib/theme";
import { EVENT_THEMES, eventIntroCookie, eventThemeForPath, type EventThemeId } from "@/lib/event-theme";
import { EVENT_PRELOADERS, type PreloaderPhase } from "@/components/event-themes/preloaders";
import { cn } from "@/lib/utils";
import { ACTIVITIES } from "./activities";
import s from "./v2.module.css";

// Working screens and mid-task links open straight away: the preloader is for people arriving to browse.
const QUIET = /^\/(?:admin|ops|host|book|me|x|login|onboarding|claim|organiser|legal)(?:\/|$)/;

const WORD = "url(/brand/tonite-wordmark-plum.svg) center / contain no-repeat";
const MIN_MS = 1600; // long enough to see a few activities
const MAX_MS = 4500; // never hold a slow page hostage

/**
 * Preloader: tonite's own plays on the first guest page of each visit. An event with a theme (lib/event-theme.ts)
 * plays its own instead, the first time its page is opened in a visit, from a link or from inside the site.
 * What has played is kept in session cookies, so `firstVisit` and `playedThemes` come from the server and the sheet
 * is in the first paint. ?debug=true replays it.
 */
export function V2Preloader({ firstVisit, playedThemes }: { firstVisit: boolean; playedThemes: EventThemeId[] }) {
  const debug = ["true", "1"].includes(useSearchParams().get("debug")?.toLowerCase() ?? "");
  const pathname = usePathname();
  const [siteDone, setSiteDone] = useState(!firstVisit);
  const [themesDone, setThemesDone] = useState<EventThemeId[]>(playedThemes);
  // The address whose ?debug=true replay has finished.
  const [replayed, setReplayed] = useState<string | null>(null);

  const theme = eventThemeForPath(pathname);
  const replay = debug && replayed !== pathname;
  const play = replay || (theme ? !themesDone.includes(theme) : !siteDone && !QUIET.test(pathname));
  if (!play) return null;
  return (
    <Sheet
      key={theme ?? "site"}
      theme={theme}
      onDone={() => {
        // A themed one counts as the visit's preloader too, so the next page opens straight away.
        setSiteDone(true);
        if (theme) setThemesDone((t) => [...t, theme]);
        setReplayed(pathname);
      }}
    />
  );
}

/**
 * The sheet itself: covers the page until it has loaded (min/max above), plays the theme's ending if it has one,
 * then lifts. Reduced motion lifts straight away.
 */
function Sheet({ theme, onDone }: { theme: EventThemeId | null; onDone: () => void }) {
  const [phase, setPhase] = useState<PreloaderPhase>("loading");
  const finaleMs = theme ? EVENT_THEMES[theme].finaleMs : 0;

  useEffect(() => {
    for (const name of theme ? [V2_INTRO_COOKIE, eventIntroCookie(theme)] : [V2_INTRO_COOKIE]) document.cookie = `${name}=1; path=/; samesite=lax`;
    const root = document.documentElement;
    root.style.overflow = "hidden";
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const loaded = new Promise<void>((r) => (document.readyState === "complete" ? r() : addEventListener("load", () => r(), { once: true })));
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    let live = true;
    void (async () => {
      await Promise.race([Promise.all([loaded, document.fonts.ready, wait(reduce ? 0 : MIN_MS)]), wait(MAX_MS)]);
      if (live && finaleMs && !reduce) {
        setPhase("finale");
        await wait(finaleMs);
      }
      if (live) setPhase("leaving");
    })();
    return () => {
      live = false;
      root.style.overflow = "";
    };
  }, [theme, finaleMs]);

  // Backstop in case animationend never fires (e.g. the tab was hidden).
  useEffect(() => {
    if (phase !== "leaving") return;
    const t = setTimeout(onDone, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per lift, whatever the parent re-renders
  }, [phase]);

  const Scene = theme ? EVENT_PRELOADERS[theme] : SiteScene;
  return (
    <div
      className={cn(s.preloader, phase === "leaving" && s.preloaderOut)}
      style={theme ? { background: EVENT_THEMES[theme].background, overflow: "hidden" } : undefined}
      role="status"
      aria-label="Loading"
      onAnimationEnd={(e) => e.target === e.currentTarget && e.animationName.includes("preloaderOut") && onDone()}
    >
      <Scene phase={phase} />
    </div>
  );
}

/** tonite's own: the mascot flips through things to do while a loop track fills. */
function SiteScene({ phase }: { phase: PreloaderPhase }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const flip = setInterval(() => setI((n) => (n + 1) % ACTIVITIES.length), 650);
    return () => clearInterval(flip);
  }, []);
  const { label, Scene } = ACTIVITIES[i];
  return (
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
  );
}
