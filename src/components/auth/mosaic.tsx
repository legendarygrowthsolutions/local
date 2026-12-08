import "./mosaic.css";

/**
 * Decorative tone-on-tone tiles (wireframe 01) with small looping SVG scenes.
 * Purely visual, so hidden from assistive tech; animations live in mosaic.css (`.mz-*`)
 * and stop under prefers-reduced-motion.
 */
export function Mosaic() {
  const tile = "mosaic relative flex items-end overflow-hidden rounded-[18px] p-2.5 text-xs font-semibold";
  return (
    <div className="grid grid-cols-3 grid-rows-[124px_124px] gap-2 lg:grid-rows-[180px_180px] lg:gap-3" aria-hidden>
      <div className={`${tile} row-span-2 bg-feature text-feature-muted`}>
        <LiveGigs />
        <span className="relative">Live gigs</span>
      </div>
      <div className={`${tile} bg-tone-1 text-ink-2`}>
        <Pickleball />
        <span className="relative">Pickleball</span>
      </div>
      <div className={`${tile} bg-tone-2 text-ink-2`}>
        <Pottery />
        <span className="relative">Pottery</span>
      </div>
      <div className={`${tile} bg-tone-3 text-ink-2`}>
        <RunClub />
        <span className="relative">Run club</span>
      </div>
      <div className={`${tile} bg-tone-0 text-ink-2`}>
        <ArtShows />
        <span className="relative">Art shows</span>
      </div>
    </div>
  );
}

/** Stage light that breathes, ripples of sound, an equaliser and drifting notes. */
function LiveGigs() {
  return (
    <>
      <span className="mz-drift absolute -right-[50px] -top-10 size-[140px] rounded-full bg-feature-2 lg:size-[200px]" />
      <svg viewBox="0 0 120 120" className="absolute -left-[15px] top-[56px] size-[120px] overflow-visible lg:top-[80px] lg:size-[160px]">
        <circle cx="60" cy="60" r="27" className="mz-ripple fill-none stroke-spark" strokeWidth="2" />
        <circle cx="60" cy="60" r="27" className="mz-ripple fill-none stroke-spark [animation-delay:-1.3s]" strokeWidth="2" />
        <circle cx="60" cy="60" r="27" className="mz-pulse fill-spark" />
      </svg>
      <svg viewBox="0 0 40 40" className="absolute right-4 top-[118px] size-9 overflow-visible lg:right-8 lg:top-[170px] lg:size-12">
        <g className="mz-note fill-brand-soft">
          <path d="M14 30V10l14-4v20" className="fill-none stroke-brand-soft" strokeWidth="2.5" strokeLinejoin="round" />
          <ellipse cx="10.5" cy="30" rx="4.5" ry="3.5" />
          <ellipse cx="24.5" cy="26" rx="4.5" ry="3.5" />
        </g>
        <g className="mz-note fill-feature-muted [animation-delay:-1.6s]">
          <path d="M6 22V8" className="fill-none stroke-feature-muted" strokeWidth="2" />
          <ellipse cx="3.5" cy="22" rx="3.5" ry="2.7" />
        </g>
      </svg>
      <svg viewBox="0 0 52 32" className="absolute bottom-9 left-3 h-8 w-[52px] lg:bottom-11 lg:left-4 lg:h-10 lg:w-[66px]">
        {[0, 1, 2, 3, 4].map((i) => (
          <rect
            key={i}
            x={i * 11}
            y="0"
            width="6"
            height="32"
            rx="3"
            className="mz-eq fill-feature-3"
            style={{ animationDelay: `${[-0.2, -0.7, -0.4, -0.9, -0.1][i]}s`, animationDuration: `${[0.9, 1.1, 0.8, 1.2, 1][i]}s` }}
          />
        ))}
      </svg>
    </>
  );
}

/** A holey ball lobbed back and forth over a spinning ring. */
function Pickleball() {
  return (
    <>
      <svg viewBox="0 0 70 70" className="mz-spin absolute -right-[18px] -top-[18px] size-[70px] lg:size-[90px]">
        <circle cx="35" cy="35" r="31" className="fill-none stroke-[#d3dccf]" strokeWidth="8" strokeDasharray="150 45" strokeLinecap="round" />
      </svg>
      <svg viewBox="0 0 100 64" className="absolute left-2 top-7 h-16 w-[100px] overflow-visible lg:left-4 lg:top-12 lg:h-20 lg:w-[125px]">
        <path d="M10 56 Q50 -8 90 56" className="fill-none stroke-[#d3dccf]" strokeWidth="1.5" strokeDasharray="3 4" />
        <g className="mz-x">
          <ellipse cx="10" cy="60" rx="6" ry="1.6" className="mz-shadow fill-[#d3dccf]" />
          <g className="mz-y">
            <circle cx="10" cy="54" r="6.5" className="fill-[#c4d0bd]" />
            <circle cx="8" cy="52" r="1.1" className="fill-tone-1" />
            <circle cx="12.4" cy="53" r="1.1" className="fill-tone-1" />
            <circle cx="9.6" cy="56.8" r="1.1" className="fill-tone-1" />
          </g>
        </g>
      </svg>
    </>
  );
}

/** A pot on the wheel: a highlight sweeps round the body while the wheel turns. */
function Pottery() {
  return (
    <svg viewBox="0 0 84 72" className="absolute left-3 top-3 h-[72px] w-[84px] lg:left-5 lg:top-5 lg:h-[100px] lg:w-[117px]">
      <defs>
        <clipPath id="mz-pot">
          <path d="M31 10H53Q52 16 48.5 19Q64 27 62 43Q60 55 50 57H34Q24 55 22 43Q20 27 35.5 19Q32 16 31 10Z" />
        </clipPath>
      </defs>
      <ellipse cx="42" cy="63" rx="36" ry="6" className="fill-[#e7d8cf]" />
      <ellipse cx="42" cy="63" rx="30" ry="4" className="mz-wheel fill-none stroke-[#d9c6b9]" strokeWidth="1.5" strokeDasharray="10 8" />
      <path d="M31 10H53Q52 16 48.5 19Q64 27 62 43Q60 55 50 57H34Q24 55 22 43Q20 27 35.5 19Q32 16 31 10Z" className="fill-[#e2d2c7]" />
      <g clipPath="url(#mz-pot)">
        <path d="M20 32H64M20 40H64M20 48H64" className="stroke-[#d6c3b6]" strokeWidth="1.2" />
        <rect x="0" y="0" width="7" height="72" className="mz-sheen fill-tone-2 opacity-70" />
      </g>
    </svg>
  );
}

/** A track band with a rolling lane line and runners pacing along it. */
function RunClub() {
  return (
    <svg viewBox="0 0 320 40" className="absolute -left-6 top-[26px] h-10 w-[320px] origin-left -rotate-[14deg] overflow-visible lg:top-[44px] lg:h-14 lg:w-[448px]">
      <rect x="0" y="12" width="320" height="16" className="fill-[#d3dae6]" />
      <line x1="0" y1="20" x2="320" y2="20" className="mz-lane stroke-tone-3" strokeWidth="1.5" strokeDasharray="8 8" />
      {[
        { y: 16, d: "4.2s", delay: "0s", c: "fill-[#9fabc0]" },
        { y: 24, d: "5.4s", delay: "-2s", c: "fill-[#b5bfd1]" },
        { y: 16, d: "6.6s", delay: "-4.5s", c: "fill-[#aab5c9]" },
      ].map((r, i) => (
        <g key={i} className="mz-run" style={{ animationDuration: r.d, animationDelay: r.delay }}>
          <line x1="-14" y1={r.y} x2="-5" y2={r.y} className="stroke-[#c3cbda]" strokeWidth="2" strokeLinecap="round" />
          <circle cx="0" cy={r.y} r="3.6" className={`mz-stride ${r.c}`} />
        </g>
      ))}
    </svg>
  );
}

/** A swaying canvas with a brushstroke that paints itself, plus a twinkle. */
function ArtShows() {
  return (
    <>
      <svg viewBox="0 0 54 54" className="mz-sway absolute right-3.5 top-3.5 size-[54px] lg:right-6 lg:top-6 lg:size-[78px]">
        <rect x="1" y="1" width="52" height="52" rx="12" className="fill-[#cfe3e1]" />
        <path d="M12 36C17 24 22 22 26 30S36 38 42 18" className="mz-paint fill-none stroke-[#8fc0bb]" strokeWidth="4" strokeLinecap="round" pathLength="100" />
      </svg>
      <svg viewBox="0 0 16 16" className="mz-twinkle absolute left-5 top-6 size-3.5 lg:left-8 lg:top-10 lg:size-5">
        <path d="M8 0Q9 7 16 8Q9 9 8 16Q7 9 0 8Q7 7 8 0Z" className="fill-[#b9d6d3]" />
      </svg>
    </>
  );
}
