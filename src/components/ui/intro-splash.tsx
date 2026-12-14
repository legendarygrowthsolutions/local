"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePagePath } from "@/lib/use-page-path";
import { INTRO_COOKIE } from "@/lib/theme";
import { SITE_TAGLINE } from "@/lib/utils";

const WORD = "url(/brand/tonite-wordmark-plum.svg) center / contain no-repeat";
const LAMP = "url(/brand/tonite-spotlight-plum.svg) center / contain no-repeat";

/**
 * First-visit intro: the lamp (the dot of the i) comes on, its beam drops, and the beam reveals the wordmark.
 * Shown once per browser (cookie), so `firstVisit` comes from the server and the overlay is in the first
 * paint, with no flash of the page behind it. Add ?debug=true to any URL to replay it.
 * It stays off the working areas (host, admin, ops, booking, account) and plays on the first guest page instead.
 * The motion is CSS only (globals.css, .intro-*); with reduced motion on it ends at once.
 */
// Working screens and mid-task links open straight away: the intro is for people arriving to browse.
export const QUIET = /^\/(?:admin|ops|host|book|me|x|login|onboarding|claim|organiser|legal)(?:\/|$)/;

// Same canvas as the wordmark, so only the i appears to change.
const SWAPS = ["sports", "supper", "open-mic"].map((k) => `url(/brand/tonite-${k}-aligned.svg) center / contain no-repeat`);

export function IntroSplash({ firstVisit }: { firstVisit: boolean }) {
  const debug = ["true", "1"].includes(useSearchParams().get("debug")?.toLowerCase() ?? "");
  const quiet = QUIET.test(usePagePath());
  const [done, setDone] = useState(false);
  const show = !done && (debug || (firstVisit && !quiet));

  useEffect(() => {
    if (firstVisit && !quiet) document.cookie = `${INTRO_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
  }, [firstVisit, quiet]);

  if (!show) return null;
  return (
    <div className="intro" aria-hidden onAnimationEnd={(e) => e.animationName === "intro-out" && setDone(true)}>
      <div className="intro-mark">
        <span className="intro-word" style={{ mask: WORD, WebkitMask: WORD }} />
        <span className="intro-i" style={{ mask: WORD, WebkitMask: WORD }} />
        {SWAPS.map((m) => (
          <span key={m} className="intro-swap" style={{ mask: m, WebkitMask: m }} />
        ))}
        <span className="intro-lamp" style={{ mask: LAMP, WebkitMask: LAMP }} />
      </div>
      <p className="intro-tagline font-display-hero italic">{SITE_TAGLINE}</p>
    </div>
  );
}
