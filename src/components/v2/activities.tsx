"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { INK, StubG } from "./mascot";
import s from "./v2.module.css";

/**
 * The loop mascot, trying a different thing every few seconds.
 * Each scene draws the stub (box 0..120 x 0..160) plus its props in a wider
 * box (-60..180) so balls, bats and notes have room on either side.
 */

const ORANGE = "#ff6b00";
const CREAM = "#fff0d9";
const arm = { stroke: INK, strokeWidth: 4, fill: "none", strokeLinecap: "round" } as const;
const at = (x: number, y: number) => ({ transformOrigin: `${x}px ${y}px`, transformBox: "view-box" }) as const;

function Legs() {
  return (
    <g stroke={INK} strokeWidth="4" fill="none" strokeLinecap="round">
      <path d="M48 98 L44 140" />
      <ellipse cx="40" cy="142" rx="9" ry="4" fill={INK} />
      <path d="M72 98 L76 140" />
      <ellipse cx="80" cy="142" rx="9" ry="4" fill={INK} />
    </g>
  );
}

function Football() {
  return (
    <>
      {/* standing leg, then the kicking leg */}
      <g stroke={INK} strokeWidth="4" fill="none" strokeLinecap="round">
        <path d="M48 98 L44 140" />
        <ellipse cx="40" cy="142" rx="9" ry="4" fill={INK} />
        <g className={s.kick} style={at(72, 98)}>
          <path d="M72 98 L76 140" />
          <ellipse cx="80" cy="142" rx="9" ry="4" fill={INK} />
        </g>
      </g>
      <StubG legs={false} arms={false} color={ORANGE} />
      <path d="M22 70 Q8 66 0 56" {...arm} />
      <path d="M98 70 Q112 66 120 58" {...arm} />
      <g className={s.juggle}>
        <g transform="translate(108 122)">
          <circle r="10" fill={CREAM} stroke={INK} strokeWidth="3" />
          <path d="M0 -4 L4 -1 L2.5 4 L-2.5 4 L-4 -1 Z" fill={INK} />
          <path d="M0 -4 V-10 M4 -1 L9.5 -3 M2.5 4 L6 8.5 M-2.5 4 L-6 8.5 M-4 -1 L-9.5 -3" stroke={INK} strokeWidth="1.6" />
        </g>
      </g>
    </>
  );
}

function Cricket() {
  return (
    <>
      {/* stumps behind */}
      <g stroke={INK} strokeWidth="3" strokeLinecap="round">
        <path d="M-34 104 V144 M-24 104 V144 M-14 104 V144" />
        <path d="M-36 102 H-22 M-24 102 H-12" strokeWidth="2.5" />
      </g>
      <Legs />
      <StubG legs={false} arms={false} color={ORANGE} />
      <path d="M22 70 Q8 78 6 92" {...arm} />
      <path d="M98 70 Q108 78 104 84" {...arm} />
      <g transform="translate(104 84)">
        <g className={s.bat}>
          <rect x="-2.5" y="0" width="5" height="16" rx="2" fill={INK} />
          <rect x="-6" y="14" width="12" height="40" rx="4" fill="#e9c58b" stroke={INK} strokeWidth="3" />
        </g>
      </g>
      <g className={s.cricketBall}>
        <circle r="5" fill="#d9362b" stroke={INK} strokeWidth="2" />
        <path d="M-3.5 -2 Q0 0 3.5 -2" stroke={CREAM} strokeWidth="1" fill="none" />
      </g>
    </>
  );
}

export function Dance() {
  return (
    <>
      {/* disco ball */}
      <path d="M-30 0 V12" stroke={INK} strokeWidth="2" />
      <g className={s.spin} style={at(-30, 24)}>
        <circle cx="-30" cy="24" r="12" fill="#c9b8d6" stroke={INK} strokeWidth="2.5" />
        <path d="M-41 20 H-19 M-41 28 H-19 M-34 13 V35 M-26 13 V35" stroke={INK} strokeWidth="1.2" opacity="0.5" />
      </g>
      <g fill="#f4d06f" stroke={INK} strokeWidth="1.5">
        <path d="M-48 52 l3 -7 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 Z" className={s.twinkle} />
        <path d="M150 34 l2.5 -6 l2.5 6 l6 2.5 l-6 2.5 l-2.5 6 l-2.5 -6 l-6 -2.5 Z" className={s.twinkle} style={{ animationDelay: "-1.3s" }} />
      </g>
      <g className={s.danceBody} style={at(60, 142)}>
        <Legs />
        <StubG legs={false} arms={false} color={ORANGE} />
        <g className={s.danceArmL} style={at(22, 70)}>
          <path d="M22 70 Q8 78 6 92" {...arm} />
        </g>
        <g className={s.danceArmR} style={at(98, 70)}>
          <path d="M98 70 Q112 78 114 92" {...arm} />
        </g>
      </g>
      <Notes />
    </>
  );
}

export function Food() {
  return (
    <>
      <Legs />
      <StubG legs={false} arms={false} mood="none" color={ORANGE} />
      {/* mouth: smiles, then opens wide for the bite */}
      <path d="M50 65 Q60 74 70 65" stroke={INK} strokeWidth="3.5" fill="none" strokeLinecap="round" className={s.mouthShut} />
      <ellipse cx="60" cy="68" rx="8" ry="7" fill={INK} className={s.mouthOpen} />
      {/* a drink in the other hand */}
      <path d="M22 70 Q10 80 6 92" {...arm} />
      <path d="M12 74 L16 62 L22 58" stroke={INK} strokeWidth="2.5" fill="none" />
      <path d="M-6 88 H18 L14 116 H-2 Z" fill="#e0569b" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M-8 86 H20" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      {/* slice of pizza on its way to the mouth */}
      <g className={s.feed} style={at(98, 70)}>
        <path d="M98 70 Q108 78 116 74" {...arm} />
        <path d="M80 70 L120 52 L124 88 Z" fill="#f4d06f" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <path d="M120 52 Q128 70 124 88" stroke="#c9822b" strokeWidth="7" fill="none" strokeLinecap="round" />
        <path d="M120 52 Q128 70 124 88" stroke={INK} strokeWidth="2" fill="none" opacity="0.4" />
        <circle cx="104" cy="66" r="3.5" fill="#d9362b" />
        <circle cx="112" cy="76" r="3.5" fill="#d9362b" />
      </g>
      <g fill="#c9822b">
        <circle cx="70" cy="82" r="2" className={s.crumb} />
        <circle cx="76" cy="84" r="1.6" className={s.crumb} style={{ animationDelay: "-0.3s" }} />
      </g>
    </>
  );
}

export function Pickleball() {
  return (
    <>
      <Legs />
      <StubG legs={false} arms={false} mood="wow" color={ORANGE} />
      <path d="M22 70 Q10 76 8 88" {...arm} />
      <path d="M98 70 Q110 74 116 70" {...arm} />
      <g transform="translate(116 70)">
        <g className={s.paddle}>
          <rect x="-1" y="-3" width="14" height="6" rx="3" fill={INK} />
          <ellipse cx="30" cy="0" rx="18" ry="9" fill="#2f9e8f" stroke={INK} strokeWidth="3" />
        </g>
      </g>
      <g className={s.dink}>
        <g transform="translate(146 54)">
          <circle r="7" fill="#d9e021" stroke={INK} strokeWidth="2.5" />
          <circle cx="-2.5" cy="-2" r="1.3" fill={INK} opacity="0.6" />
          <circle cx="2.5" cy="1" r="1.3" fill={INK} opacity="0.6" />
          <circle cx="-1" cy="3.5" r="1.3" fill={INK} opacity="0.6" />
        </g>
      </g>
    </>
  );
}

function Movie() {
  return (
    <>
      <Legs />
      <StubG legs={false} arms={false} mood="wow" color={ORANGE} />
      {/* 3D glasses */}
      <g stroke={INK} strokeWidth="2.5" strokeLinejoin="round">
        <rect x="37" y="44" width="20" height="15" rx="3" fill="#e0453a" fillOpacity="0.75" />
        <rect x="63" y="44" width="20" height="15" rx="3" fill="#2fa8d8" fillOpacity="0.75" />
        <path d="M57 50 H63 M37 48 L22 44 M83 48 L98 44" fill="none" />
      </g>
      <path d="M22 70 Q8 78 6 92" {...arm} />
      <path d="M98 72 Q110 82 106 90" {...arm} />
      {/* popcorn */}
      <g className={s.pop}>
        <circle cx="110" cy="78" r="3.5" fill={CREAM} stroke={INK} strokeWidth="1.5" />
      </g>
      <g className={s.pop} style={{ animationDelay: "-0.5s" }}>
        <circle cx="120" cy="76" r="3" fill={CREAM} stroke={INK} strokeWidth="1.5" />
      </g>
      <g fill={CREAM} stroke={INK} strokeWidth="2">
        <circle cx="106" cy="84" r="5" />
        <circle cx="114" cy="81" r="5.5" />
        <circle cx="122" cy="84" r="5" />
      </g>
      <path d="M100 86 H128 L123 118 H105 Z" fill={CREAM} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M107.5 86 L109.5 118 M120.5 86 L118.5 118" stroke="#e0453a" strokeWidth="5" />
      <path d="M100 86 H128 L123 118 H105 Z" fill="none" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
    </>
  );
}

function OpenMic() {
  return (
    <>
      <g className={s.danceBody} style={{ ...at(60, 142), animationDuration: "1.6s" }}>
        <Legs />
        <StubG legs={false} arms={false} mood="wow" color={ORANGE} wave />
        <g className={s.wave} style={at(22, 70)}>
          <path d="M22 70 Q8 62 4 46" {...arm} />
        </g>
        <path d="M98 70 Q104 86 92 86" {...arm} />
        <path d="M92 86 L84 76" stroke={INK} strokeWidth="6" strokeLinecap="round" />
        <circle cx="80" cy="70" r="8" fill="#6e1d59" stroke={INK} strokeWidth="2.5" />
        <path d="M74 67 L84 75 M76 64 L86 72 M74 72 L80 76" stroke={CREAM} strokeWidth="1.2" opacity="0.6" />
      </g>
      <Notes />
    </>
  );
}

function Notes() {
  return (
    <g fill="#f4d06f" stroke={INK} strokeWidth="2">
      <g className={s.floatUp}>
        <circle cx="140" cy="70" r="6" />
        <path d="M146 70 V48 L156 45" fill="none" stroke={INK} strokeWidth="2.5" />
      </g>
      <g className={s.floatUp} style={{ animationDelay: "-1.4s" }}>
        <circle cx="-22" cy="88" r="5.5" />
        <path d="M-16.5 88 V68" fill="none" stroke={INK} strokeWidth="2.5" />
      </g>
    </g>
  );
}

export const ACTIVITIES = [
  { label: "Football", Scene: Football },
  { label: "Box cricket", Scene: Cricket },
  { label: "Dance class", Scene: Dance },
  { label: "Street food", Scene: Food },
  { label: "Pickleball", Scene: Pickleball },
  { label: "Movie night", Scene: Movie },
  { label: "Open mic", Scene: OpenMic },
];

export function ActivityStub({ className, captionClassName }: { className?: string; captionClassName?: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % ACTIVITIES.length), 3200);
    return () => clearInterval(t);
  }, []);
  const { label, Scene } = ACTIVITIES[i];
  return (
    <>
      <div className={className}>
        <AnimatePresence mode="wait" initial={false}>
          <m.svg
            key={label}
            viewBox="-60 0 240 160"
            className="h-full w-auto overflow-visible"
            aria-hidden
            initial={{ opacity: 0, scale: 0.85, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 8 }}
            transition={{ duration: 0.22 }}
            style={{ transformOrigin: "50% 90%" }}
          >
            <Scene />
          </m.svg>
        </AnimatePresence>
      </div>
      <div className={captionClassName} aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <m.span
            key={label}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="inline-block rounded-full bg-plum/10 px-3 py-1 text-sm font-semibold text-plum"
          >
            {label} tonight
          </m.span>
        </AnimatePresence>
      </div>
    </>
  );
}
