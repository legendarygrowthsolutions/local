"use client";

import { cn } from "@/lib/utils";
import type { PreloaderPhase } from "../preloaders";
import { KITES, Patang } from "./kite-art";
import s from "./preloader.module.css";

const WORD = "url(/brand/tonite-wordmark-plum.svg) center / contain no-repeat";
const SHOUT = [..."O kaaat!"];

/** A kite fight (pench): two strings saw at each other while the page loads, then one is cut. "O kaaat!" */
export default function KitePreloader({ phase }: { phase: PreloaderPhase }) {
  const cut = phase !== "loading";
  return (
    <div className={cn("flex h-full w-full flex-col items-center justify-center overflow-hidden", s.sky)}>
      <div className="relative w-full max-w-[400px]">
        <svg aria-hidden viewBox="0 0 400 420" className="mx-auto block h-[min(56dvh,440px)] max-w-full overflow-visible">
          {/* The kite that loses. Its string is in two parts, split where the other one crosses it. */}
          <g className={cn(s.saw, s.right)}>
            <path className={cn(cut && s.slack)} d="M1060 1470 194.5 233.5" stroke="#470937" strokeWidth="2" fill="none" />
            <g className={cn(cut && s.lost)}>
              <path d="M194.5 233.5 115 120" stroke="#470937" strokeWidth="2" fill="none" />
              <g transform="translate(65 70) rotate(-22 50 50)">
                <Patang colors={KITES[1]} />
              </g>
            </g>
          </g>
          <g className={cn(s.saw, s.left)}>
            <g className={cn(cut && s.won)}>
              <path d="M-613 1470 285 95" stroke="#fff" strokeWidth="2.5" fill="none" />
              <g transform="translate(235 45) rotate(22 50 50)">
                <Patang colors={KITES[0]} />
              </g>
            </g>
          </g>
          {cut && (
            <g className={s.snap} stroke="#470937" strokeWidth="5" strokeLinecap="round">
              <path d="M194 205V178M194 262v27M166 233h-27M222 233h27M174 213l-18-18M214 213l18-18M174 253l-18 18M214 253l18 18" />
            </g>
          )}
        </svg>
        {cut && (
          <p aria-hidden className="absolute inset-x-0 top-[52%] flex -rotate-6 justify-center text-[60px] font-bold leading-none tracking-[-0.04em] md:text-[76px]">
            <span className="flex rounded-2xl border-[3px] border-plum bg-[#f4d06f] px-5 pb-3 pt-2 text-plum">
              {SHOUT.map((c, i) => (
                <span key={i} className={s.letter} style={{ animationDelay: `${i * 45}ms` }}>
                  {c === " " ? "\u00a0" : c}
                </span>
              ))}
            </span>
          </p>
        )}
      </div>
      <p aria-hidden className={cn("mt-8 h-6 text-base font-semibold text-plum transition-opacity", cut && "opacity-0")}>
        Dheel de, dheel de…
      </p>
      <span className="mt-6 block h-7 w-[104px] bg-plum" style={{ mask: WORD, WebkitMask: WORD }} aria-hidden />
    </div>
  );
}
