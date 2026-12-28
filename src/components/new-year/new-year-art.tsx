import { cn } from "@/lib/utils";
import s from "./new-year.module.css";

const GOLD = "#f4d06f";
const TANGERINE = "#ff6b00";
const CREAM = "#fff0d9";

/** One flat firework: alternating long and short rays, with a spark at the end of each long one. */
function Burst({ x, y, r, rays, color, delay }: { x: number; y: number; r: number; rays: number; color: string; delay: number }) {
  // Rounded, so the server and the browser print the same numbers.
  const at = (i: number, d: number) => {
    const a = (i / rays) * Math.PI * 2;
    return [(x + Math.cos(a) * d).toFixed(1), (y + Math.sin(a) * d).toFixed(1)];
  };
  return (
    <g className={s.burst} style={{ ["--delay" as string]: `${delay}s` }} stroke={color} fill={color} strokeWidth={r > 60 ? 4 : 3} strokeLinecap="round">
      {Array.from({ length: rays }, (_, i) => {
        const long = i % 2 === 0;
        const [x1, y1] = at(i, r * 0.32);
        const [x2, y2] = at(i, r * (long ? 0.78 : 0.56));
        const [cx, cy] = at(i, r);
        return (
          <g key={i}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} />
            {long && <circle cx={cx} cy={cy} r={r > 60 ? 4 : 3} stroke="none" />}
          </g>
        );
      })}
    </g>
  );
}

/** Fireworks in the top right corner of a dark panel, clear of the text below. Decorative; the panel must be `relative overflow-hidden`. */
export function Fireworks({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 480 270" className={cn("pointer-events-none absolute right-0 top-0 w-full max-w-[620px]", className)}>
      <Burst x={386} y={92} r={92} rays={20} color={TANGERINE} delay={0} />
      <Burst x={216} y={44} r={44} rays={14} color={GOLD} delay={-1.7} />
      <Burst x={440} y={222} r={40} rays={14} color={GOLD} delay={-3.1} />
    </svg>
  );
}

/** The year in big numerals, with a clock striking midnight for its zero. Decorative: say the year in text too. */
export function YearClock({ year, className }: { year: number; className?: string }) {
  const [a, , ...rest] = String(year);
  return (
    <div aria-hidden className={cn("flex select-none items-center font-display font-bold tracking-[-0.05em] text-cream", className, "leading-[0.8]")}>
      <span>{a}</span>
      <svg viewBox="0 0 100 100" className="mx-[0.03em] size-[0.8em] flex-none">
        <circle cx="50" cy="50" r="42" fill={GOLD} stroke={CREAM} strokeWidth="9" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1="50" y1="17" x2="50" y2={i % 3 ? 21 : 25} stroke="#470937" strokeWidth={i % 3 ? 2.5 : 4} strokeLinecap="round" transform={`rotate(${i * 30} 50 50)`} />
        ))}
        <line x1="50" y1="50" x2="50" y2="33" stroke="#470937" strokeWidth="7" strokeLinecap="round" />
        <line className={s.minute} x1="50" y1="50" x2="50" y2="23" stroke={TANGERINE} strokeWidth="4.5" strokeLinecap="round" />
        <circle cx="50" cy="50" r="5" fill="#470937" />
      </svg>
      <span>{rest.join("")}</span>
    </div>
  );
}
