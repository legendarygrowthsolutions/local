import { Check, Moon, Sun, Sunrise, Sunset } from "lucide-react";
import type { PlayBandId } from "@/lib/sports/themes";
import type { PlayBandSummary } from "@/services/sport-page";
import { cn } from "@/lib/utils";

/** Each band is coloured like its sky: dawn peach, daytime blue, sunset coral, night indigo. */
const LOOK: Record<PlayBandId, { icon: typeof Sun; bg: string; ink: string; sub: string; badge: string; badgeInk: string; ring: string }> = {
  sunrise: { icon: Sunrise, bg: "linear-gradient(160deg,#FFF4E6 0%,#FFDCC4 100%)", ink: "#6B2E0E", sub: "#9A5530", badge: "#F59E4B", badgeInk: "#fff", ring: "#E07A2E" },
  day: { icon: Sun, bg: "linear-gradient(160deg,#EEF8FF 0%,#CDE7FB 100%)", ink: "#0B3F66", sub: "#3D6E92", badge: "#F7C934", badgeInk: "#5A4100", ring: "#2E86C9" },
  evening: { icon: Sunset, bg: "linear-gradient(160deg,#FFE7DD 0%,#F5C3D2 100%)", ink: "#6E1A38", sub: "#9C4562", badge: "#E8604C", badgeInk: "#fff", ring: "#C9406A" },
  late: { icon: Moon, bg: "linear-gradient(160deg,#272C66 0%,#151838 100%)", ink: "#FFFFFF", sub: "#B9BCE6", badge: "#3B4190", badgeInk: "#F3E9A8", ring: "#A9A3FF" },
};

/** "When do you want to play?": one card per time of day, with the soonest free court. Tapping one filters the list. */
export function PlayBands({ bands, active, onPick }: { bands: PlayBandSummary[]; active?: string; onPick: (id: string | undefined) => void }) {
  if (!bands.some((b) => b.venues)) return null;
  return (
    <section className="flex flex-col gap-2.5" aria-labelledby="play-bands">
      <h2 id="play-bands" className="px-5 text-sm font-bold md:px-0">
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
              className={cn("relative flex w-[172px] flex-none flex-col gap-2.5 rounded-[20px] p-3.5 text-left transition-[box-shadow,transform] active:scale-[.98] disabled:opacity-45 md:w-auto", on ? "shadow-md" : "hover:shadow-sm")}
              style={{ background: look.bg, color: look.ink, boxShadow: on ? `inset 0 0 0 2px ${look.ring}` : undefined }}
            >
              <span className="flex items-start justify-between">
                <span className="grid size-9 place-items-center rounded-full" style={{ background: look.badge, color: look.badgeInk }} aria-hidden>
                  <Icon className="size-[18px]" strokeWidth={2.2} />
                </span>
                {on && (
                  <span className="grid size-5 place-items-center rounded-full" style={{ background: look.ring, color: "#fff" }} aria-hidden>
                    <Check className="size-3" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className="flex flex-col">
                <b className="whitespace-nowrap text-[15px] leading-tight">{b.label}</b>
                <span className="whitespace-nowrap text-[12px] font-medium" style={{ color: look.sub }}>
                  {b.hint}
                </span>
              </span>
              <span className="flex min-h-[34px] flex-col text-[12px] leading-snug">
                {b.first ? (
                  <>
                    <span className="font-semibold">Free {b.first.when.replace(/^Today/, "today").replace(/^Tomorrow/, "tomorrow")}</span>
                    <span className="flex min-w-0 gap-1" style={{ color: look.sub }}>
                      <span className="truncate">{b.first.venue}</span>
                      {b.venues > 1 && <span className="flex-none">+{b.venues - 1} more</span>}
                    </span>
                  </>
                ) : (
                  <span style={{ color: look.sub }}>Nothing free today or tomorrow</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
