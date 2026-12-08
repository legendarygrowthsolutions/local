import { ChevronDown } from "lucide-react";
import type { SportTheme } from "@/lib/sports/themes";

/** "New to pickleball?": the rules in 30 seconds, what to bring, and a shortcut to venues that rent gear. Collapsed by default. */
export function BeginnerCard({ theme, gearVenues, onShowGear }: { theme: SportTheme; gearVenues: number; onShowGear: () => void }) {
  const b = theme.beginner;
  if (!b) return null;
  return (
    <details className="group mx-5 rounded-[20px] border border-line bg-surface md:mx-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
        <span className="flex flex-col">
          <b className="text-[15px]">{b.title}</b>
          <span className="text-[13px] text-muted">The rules in 30 seconds, and what to bring</span>
        </span>
        <ChevronDown className="size-5 flex-none text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="flex flex-col gap-4 border-t border-line px-4 pb-4 pt-3.5">
        <p className="text-sm text-ink-2">{b.lede}</p>
        <dl className="grid gap-3 sm:grid-cols-2">
          {b.rules.map((r, i) => (
            <div key={r.term} className="flex gap-3">
              <span className="grid size-7 flex-none place-items-center rounded-full font-display text-sm font-bold" style={{ background: theme.colors.bg, color: theme.colors.accent }} aria-hidden>
                {i + 1}
              </span>
              <div>
                <dt className="text-sm font-bold">{r.term}</dt>
                <dd className="text-[13px] leading-snug text-muted">{r.text}</dd>
              </div>
            </div>
          ))}
        </dl>
        <div>
          <p className="mb-1.5 text-sm font-bold">Bring</p>
          <ul className="flex flex-wrap gap-1.5">
            {b.bring.map((x) => (
              <li key={x} className="rounded-xl bg-field px-2.5 py-1.5 text-[13px]">
                {x}
              </li>
            ))}
          </ul>
        </div>
        {gearVenues > 0 && (
          <button type="button" onClick={onShowGear} className="self-start rounded-full bg-ink px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-ink/90">
            Show the {gearVenues} {gearVenues === 1 ? "venue" : "venues"} with {theme.gear.toLowerCase()}
          </button>
        )}
      </div>
    </details>
  );
}
