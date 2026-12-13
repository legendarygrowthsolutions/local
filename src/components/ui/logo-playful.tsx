"use client";

import { useState } from "react";
import Link from "next/link";
import { cn, SITE_NAME } from "@/lib/utils";
import { Wordmark } from "./logo";

// Drawn on the primary wordmark's exact canvas, so the letters never move: only the i changes.
const ORDER = ["sports", "supper", "open-mic"].map((k) => `url(/brand/tonite-${k}-aligned.svg) center / contain no-repeat`);

/**
 * The header logo with a small secret: each time you point at it, the i turns into the next category
 * doodle (racquet, spoon, microphone), then back to the spotlight when you leave. At rest it is always the
 * primary wordmark, as the playbook asks of navigation. Touch screens just get the plain logo.
 */
export function PlayfulLogo({ href = "/", className }: { href?: string; className?: string }) {
  const [turn, setTurn] = useState(-1); // -1 until first hover, so the extra art is only fetched when needed
  const [on, setOn] = useState(false);
  const active = on && turn >= 0 ? turn % ORDER.length : -1;
  return (
    <Link
      href={href}
      aria-label={`${SITE_NAME} home`}
      className={cn("relative inline-flex h-[34px] shrink-0 items-center text-brand", className)}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        setTurn((t) => t + 1);
        setOn(true);
      }}
      onPointerLeave={() => setOn(false)}
    >
      <Wordmark label="" className={cn("h-full transition-opacity duration-200", active === -1 ? "opacity-100" : "opacity-0")} />
      {turn >= 0 &&
        ORDER.map((mask, i) => (
          <span key={i} aria-hidden className={cn("absolute inset-0 bg-current transition-opacity duration-200", active === i ? "opacity-100" : "opacity-0")} style={{ mask, WebkitMask: mask }} />
        ))}
    </Link>
  );
}
