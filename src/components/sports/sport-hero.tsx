import type { SportStats, SportTheme } from "@/lib/sports/themes";
import { SportArt } from "./sport-art";

/** Header card for a sport with its own look: its colours, a drawing of the court, and live numbers. */
export function SportHero({ theme, intro, stats, gearVenues, name }: { theme: SportTheme; intro: string; stats: SportStats; gearVenues: number; name: string }) {
  const { bg, ink, accent } = theme.colors;
  const unit = theme.unit ?? ["court", "courts"];
  const facts = [
    // "2 arenas" next to "2 tracks and arenas" says nothing new: only count courts when venues have several.
    stats.courts > stats.venues ? `${stats.courts} ${stats.courts === 1 ? unit[0] : unit[1]}` : null,
    // "31 covered" says nothing when every court is indoor (badminton): the intro says so instead.
    stats.covered && stats.covered < stats.courts ? `${stats.covered} covered` : null,
    gearVenues && theme.gearTag ? theme.gearTag(gearVenues) : null,
  ].filter(Boolean);
  return (
    <section className="relative mx-5 overflow-hidden rounded-[24px] px-5 pb-5 pt-5 md:mx-0 md:px-8 md:py-7" style={{ background: bg, color: ink }} aria-label={`${name} in ${stats.city}`}>
      <SportArt theme={theme} className="pointer-events-none absolute -right-16 -top-6 w-[300px] opacity-90 md:-right-6 md:top-1/2 md:w-[440px] md:-translate-y-1/2" />
      {/* Fade the drawing out behind the text so its lines never cross the words. */}
      <div className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(90deg, ${bg} 38%, ${bg}cc 52%, transparent 75%)` }} aria-hidden />
      <div className="relative flex max-w-[62%] flex-col gap-3 md:max-w-[55%]">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: accent }}>
          {name} · {stats.city}
        </p>
        <p className="font-display text-[19px] font-bold leading-snug md:text-2xl">{intro}</p>
        <ul className="flex flex-wrap gap-1.5" aria-label="At a glance">
          {facts.map((f) => (
            // Solid light chips with text in the court colour: a translucent fill lost contrast over the drawing.
            <li key={f} className="rounded-full px-3 py-1 text-[13px] font-bold shadow-sm" style={{ background: "rgba(255,255,255,.94)", color: bg }}>
              {f}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
