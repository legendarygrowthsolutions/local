import { Check, Moon, Sun, Sunrise, Sunset } from "lucide-react";
import type { PlayBandId } from "@/lib/sports/themes";
import type { PlayBandSummary } from "@/services/sport-page";
import { cn } from "@/lib/utils";

/** The day told in the brand's own colours: the icon tile warms from cream at dawn to tangerine at dusk and turns plum at night. */
const LOOK: Record<PlayBandId, { icon: typeof Sun; tile: string }> = {
  sunrise: { icon: Sunrise, tile: "bg-tint text-brand-ink" },
  day: { icon: Sun, tile: "bg-tint-hover text-brand-ink" },
  evening: { icon: Sunset, tile: "bg-tangerine text-plum" },
  late: { icon: Moon, tile: "bg-ink text-surface" },
};

/** "When do you want to play?": one compact card per time of day, with the soonest free slot and how many venues have one. Tapping one filters the list. */
export function PlayBands({ bands, active, onPick }: { bands: PlayBandSummary[]; active?: string; onPick: (id: string | undefined) => void }) {
  if (!bands.some((b) => b.venues)) return null;
  return (
    <section className="flex flex-col gap-2" aria-labelledby="play-bands">
      <h2 id="play-bands" className="px-5 text-base font-semibold md:px-0">
        When do you want to play?
      </h2>
      <div className="no-scrollbar flex gap-2.5 overflow-x-auto px-5 pb-1 md:grid md:grid-cols-4 md:px-0" role="radiogroup" aria-labelledby="play-bands">
        {bands.map((b) => {
          const look = LOOK[b.id];
          const Icon = look.icon;
          const on = active === b.id;
          return (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!b.venues}
              onClick={() => onPick(on ? undefined : b.id)}
              className={cn(
                "relative flex w-[264px] flex-none items-center gap-2.5 rounded-xl border-[1.5px] px-3 py-2.5 text-left transition-colors active:scale-[.98] disabled:opacity-45 md:w-auto",
                on ? "border-brand bg-tint" : "border-line bg-surface hover:border-line-strong",
              )}
            >
              <span className={cn("grid size-9 flex-none place-items-center rounded-lg", look.tile)} aria-hidden>
                <Icon className="size-[18px]" strokeWidth={1.8} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col text-[13px] leading-snug">
                <span className="flex items-baseline gap-1.5 whitespace-nowrap">
                  <span className="text-sm font-semibold">{b.label}</span>
                  <span className="truncate text-xs text-muted">{b.hint}</span>
                </span>
                {b.first ? (
                  <span className="flex min-w-0 gap-1 text-muted">
                    <span className="flex-none">Free {b.first.when.replace(/^Today/, "today").replace(/^Tomorrow/, "tomorrow")}</span>
                    <span className="truncate">
                      · {b.venues} {b.venues === 1 ? "venue" : "venues"}
                    </span>
                  </span>
                ) : (
                  <span className="truncate text-muted">Nothing free today or tomorrow</span>
                )}
              </span>
              {on && (
                <span className="grid size-5 flex-none place-items-center rounded-full bg-brand text-surface" aria-hidden>
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
