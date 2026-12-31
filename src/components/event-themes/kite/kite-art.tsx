import { cn } from "@/lib/utils";
import s from "./kite.module.css";

const INK = "#470937";
export const KITES = [
  ["#e6397f", "#f4d06f"],
  ["#ff6b00", "#fff0d9"],
  ["#2f9e8f", "#f4d06f"],
  ["#7a3fb0", "#ff8a33"],
] as const;

/** An Indian fighter kite (patang): square on its corner, a bowed spar and a small fin. Drawn in a 100 × 140 box. */
export function Patang({ colors: [a, b], line = INK }: { colors: readonly [string, string]; /** Outline colour: plum unless it flies over a dark page. */ line?: string }) {
  return (
    <g stroke={line} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
      <path className={s.tail} d="M50 108q9 8 0 15t0 14" fill="none" />
      <path d="M50 90 36 112H64Z" fill={b} />
      <path d="M50 4 6 50 50 98Z" fill={a} />
      <path d="M50 4 94 50 50 98Z" fill={b} />
      <path d="M6 50Q50 8 94 50" fill="none" strokeWidth="3" />
    </g>
  );
}

function Cloud({ className, delay = 0 }: { className?: string; delay?: number }) {
  return (
    <svg viewBox="0 0 160 60" className={cn("absolute overflow-visible", className)}>
      <path className={s.cloud} style={{ animationDelay: `${delay}s` }} d="M22 56a18 18 0 0 1 3-36 30 30 0 0 1 56-7 22 22 0 0 1 36 12 16 16 0 0 1 19 31Z" />
    </svg>
  );
}

/** The sky behind the top of the page on wide screens. The page's `main` must be `relative isolate`. */
export function KiteSky() {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 -top-20 -z-10 h-[804px] overflow-hidden max-md:hidden", s.sky)}>
      <Cloud className="left-[-2%] top-[150px] w-44" />
      <Cloud className="right-[3%] top-[70px] w-56" delay={-7} />
      <Cloud className="right-[24%] top-[470px] w-40" delay={-11} />
    </div>
  );
}

/** Phones: the same sky on the content sheet, under the poster. The sheet must be `relative isolate`. */
export function PhoneSky() {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-0 -z-10 h-[860px] overflow-hidden rounded-t-[28px] md:hidden", s.phoneSky)}>
      <Cloud className="right-[-6%] top-[52px] w-36" />
      <Cloud className="left-[-14%] top-[250px] w-32" delay={-7} />
      <Cloud className="right-[-10%] top-[430px] w-40" delay={-11} />
    </div>
  );
}

function HeroKite({ colors, className, sway, delay }: { colors: readonly [string, string]; className: string; sway: number; delay: number }) {
  return (
    <svg viewBox="0 0 100 300" className={cn("absolute bottom-0 overflow-visible", s.sway, className)} style={{ ["--sway" as string]: `${sway}s`, animationDelay: `${delay}s` }}>
      <path d="M50 52Q58 200 104 310" fill="none" stroke="#fff" strokeWidth="1.5" />
      <Patang colors={colors} />
    </svg>
  );
}

/** Kites in the soft space either side of the poster. Goes over the hero; taps fall through to the photo. */
export function HeroKites() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden md:rounded-[28px]">
      <HeroKite colors={KITES[0]} className="left-[2%] h-[62%] md:left-[7%] md:h-[80%]" sway={5.5} delay={-2} />
      <HeroKite colors={KITES[2]} className="left-[19%] h-[44%] max-md:hidden" sway={7} delay={-4} />
      <HeroKite colors={KITES[1]} className="right-[2%] h-[56%] md:right-[8%] md:h-[72%]" sway={6.5} delay={-1} />
    </div>
  );
}

/** Rests on the Book button and takes off on hover or focus. Put it inside a `relative` link. */
export function ButtonKite() {
  return (
    <svg aria-hidden viewBox="0 0 100 140" className={cn("pointer-events-none absolute right-5 top-3.5 h-8 overflow-visible", s.takeoff)}>
      <Patang colors={KITES[0]} />
    </svg>
  );
}
