import { cn } from "@/lib/utils";
import s from "./v2.module.css";

export const INK = "#1f0318";

/**
 * The v2 mascot: a ticket stub with a face, drawn as an SVG group so scenes can place it.
 * Its own box is 120 x 160; the body sits in the top 100, legs below.
 */
export function StubG({
  color = "#ff6b00",
  x = 0,
  y = 0,
  scale = 1,
  wave = false,
  legs = true,
  arms = true,
  mood = "happy",
  armUp = false,
}: {
  color?: string;
  x?: number;
  y?: number;
  scale?: number;
  wave?: boolean;
  legs?: boolean;
  /** Off when a scene draws its own (moving) arms. */
  arms?: boolean;
  /** "none" leaves the mouth off so a scene can animate its own. */
  mood?: "happy" | "meh" | "wow" | "none";
  armUp?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} strokeLinecap="round" strokeLinejoin="round">
      {legs && (
        <g stroke={INK} strokeWidth="4" fill="none">
          <path d="M48 98 L44 140" />
          <path d="M72 98 L76 140" />
          <ellipse cx="40" cy="142" rx="9" ry="4" fill={INK} />
          <ellipse cx="80" cy="142" rx="9" ry="4" fill={INK} />
        </g>
      )}
      {arms && (
        <>
          {/* left arm */}
          <path d="M22 70 Q8 78 6 92" stroke={INK} strokeWidth="4" fill="none" />
          {/* right arm: waves, or holds something up */}
          <g className={cn(wave && s.wave)} style={{ transformOrigin: "98px 66px", transformBox: "view-box" }}>
            <path d={armUp ? "M98 66 Q114 54 116 36" : "M98 70 Q112 78 114 92"} stroke={INK} strokeWidth="4" fill="none" />
          </g>
        </>
      )}
      {/* body: a ticket with notches on both sides */}
      <path
        d="M38 10 H82 Q100 10 100 28 V46 A9 9 0 0 0 100 64 V82 Q100 100 82 100 H38 Q20 100 20 82 V64 A9 9 0 0 0 20 46 V28 Q20 10 38 10 Z"
        fill={color}
        stroke={INK}
        strokeWidth="3.5"
      />
      <path d="M30 30 H90" stroke={INK} strokeWidth="2.5" strokeDasharray="4 5" opacity="0.5" />
      {/* face */}
      <g className={s.blink} style={{ transformOrigin: "60px 52px", transformBox: "view-box" }}>
        {mood === "wow" ? (
          <>
            <circle cx="48" cy="52" r="4.5" fill={INK} />
            <circle cx="72" cy="52" r="4.5" fill={INK} />
          </>
        ) : (
          <>
            <circle cx="48" cy="52" r="3.5" fill={INK} />
            <circle cx="72" cy="52" r="3.5" fill={INK} />
          </>
        )}
      </g>
      {mood === "happy" && <path d="M50 65 Q60 74 70 65" stroke={INK} strokeWidth="3.5" fill="none" />}
      {mood === "meh" && <path d="M51 68 H69" stroke={INK} strokeWidth="3.5" fill="none" />}
      {mood === "wow" && <ellipse cx="60" cy="69" rx="5" ry="6" fill={INK} />}
      <circle cx="40" cy="62" r="4" fill={INK} opacity="0.12" />
      <circle cx="80" cy="62" r="4" fill={INK} opacity="0.12" />
    </g>
  );
}

export function Stub({ className, ...props }: React.ComponentProps<typeof StubG> & { className?: string }) {
  return (
    <svg viewBox="-4 0 128 160" className={className} aria-hidden>
      <StubG {...props} />
    </svg>
  );
}

/** Late night on the couch: scrolling, a bit bored. */
export function CouchScene({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 300" className={className} aria-hidden>
      <rect width="300" height="300" fill="#f4d06f" />
      {/* window with moon */}
      <rect x="182" y="34" width="84" height="84" rx="6" fill="#470937" stroke={INK} strokeWidth="3" />
      <path d="M224 34 V118 M182 76 H266" stroke={INK} strokeWidth="3" />
      <circle cx="246" cy="56" r="10" fill="#fff0d9" />
      <circle cx="200" cy="96" r="1.6" fill="#fff0d9" className={s.twinkle} />
      <circle cx="252" cy="100" r="1.6" fill="#fff0d9" className={s.twinkle} style={{ animationDelay: "-1s" }} />
      {/* sticky notes */}
      <rect x="28" y="40" width="34" height="30" fill="#fff0d9" stroke={INK} strokeWidth="2.5" transform="rotate(-8 45 55)" />
      <path d="M36 52 H54 M36 60 H50" stroke={INK} strokeWidth="2" transform="rotate(-8 45 55)" />
      <rect x="70" y="30" width="30" height="28" fill="#ffd2b0" stroke={INK} strokeWidth="2.5" transform="rotate(6 85 44)" />
      {/* lamp */}
      <path d="M40 228 V140" stroke={INK} strokeWidth="4" />
      <path d="M22 140 L58 140 L50 112 L30 112 Z" fill="#ff6b00" stroke={INK} strokeWidth="3" />
      {/* mascot on the couch, behind the cushions */}
      <StubG x={96} y={96} scale={0.95} legs={false} mood="meh" armUp />
      {/* phone with a glowing screen */}
      <g transform="translate(196 116) rotate(14)">
        <rect x="-10" y="-18" width="22" height="36" rx="4" fill={INK} />
        <rect x="-7" y="-14" width="16" height="26" rx="2" fill="#fff0d9" className={s.glow} />
        <path d="M-4 -8 H6 M-4 -2 H6 M-4 4 H4" stroke={INK} strokeWidth="2" className={s.scroll} />
      </g>
      {/* couch */}
      <rect x="58" y="176" width="196" height="54" rx="14" fill="#6e1d59" stroke={INK} strokeWidth="3.5" />
      <rect x="44" y="160" width="34" height="84" rx="14" fill="#5a1247" stroke={INK} strokeWidth="3.5" />
      <rect x="234" y="160" width="34" height="84" rx="14" fill="#5a1247" stroke={INK} strokeWidth="3.5" />
      <rect x="70" y="206" width="186" height="38" rx="10" fill="#57113f" stroke={INK} strokeWidth="3.5" />
      <path d="M78 244 V262 M236 244 V262" stroke={INK} strokeWidth="5" />
      <rect y="262" width="300" height="38" fill="#e3b45a" stroke={INK} strokeWidth="3" />
      {/* zzz */}
      <g fill={INK} fontFamily="ui-sans-serif, system-ui" fontWeight="700" className={s.floatUp}>
        <text x="150" y="80" fontSize="18">z</text>
        <text x="162" y="64" fontSize="14">z</text>
      </g>
    </svg>
  );
}

/** On stage at an open mic: spotlight, mic, notes. */
export function StageScene({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 300" className={className} aria-hidden>
      <rect width="300" height="300" fill="#470937" />
      {/* string lights */}
      <path d="M0 40 Q75 72 150 44 T300 46" stroke={INK} strokeWidth="2" fill="none" />
      {[20, 55, 92, 128, 170, 210, 248, 284].map((x, i) => (
        <circle key={x} cx={x} cy={i % 2 ? 54 : 50} r="5" fill={i % 3 ? "#f4d06f" : "#ff6b00"} className={s.twinkle} style={{ animationDelay: `${-i * 0.35}s` }} />
      ))}
      {/* spotlight */}
      <g className={s.sway} style={{ transformOrigin: "150px 0px", transformBox: "view-box" }}>
        <path d="M130 0 L170 0 L230 250 L70 250 Z" fill="#fff0d9" opacity="0.18" />
      </g>
      {/* curtain edges */}
      <path d="M0 0 H34 Q22 120 40 300 H0 Z" fill="#9e2a0e" stroke={INK} strokeWidth="3" />
      <path d="M300 0 H266 Q278 120 260 300 H300 Z" fill="#9e2a0e" stroke={INK} strokeWidth="3" />
      {/* stage */}
      <rect x="0" y="236" width="300" height="64" fill="#ff6b00" stroke={INK} strokeWidth="3" />
      <path d="M0 252 H300" stroke={INK} strokeWidth="2" opacity="0.4" />
      {/* mic stand */}
      <path d="M200 236 V134" stroke={INK} strokeWidth="4" />
      <path d="M186 236 H214" stroke={INK} strokeWidth="5" />
      <rect x="192" y="112" width="16" height="26" rx="8" fill="#fff0d9" stroke={INK} strokeWidth="3" />
      <StubG x={88} y={84} scale={0.95} color="#fff0d9" mood="wow" wave />
      {/* music notes */}
      <g fill="#f4d06f" stroke={INK} strokeWidth="2">
        <g className={s.floatUp}>
          <circle cx="70" cy="110" r="7" />
          <path d="M77 110 V84 L90 80" fill="none" stroke="#f4d06f" strokeWidth="3" />
        </g>
        <g className={s.floatUp} style={{ animationDelay: "-1.2s" }}>
          <circle cx="236" cy="96" r="6" />
          <path d="M242 96 V74" fill="none" stroke="#f4d06f" strokeWidth="3" />
        </g>
      </g>
    </svg>
  );
}

/** A street at night: skyline with lit windows, people heading out. Wide strip for the bottom of the page. */
export function StreetScene({ className }: { className?: string }) {
  const windows: [number, number][] = [];
  const buildings = [
    { x: 0, w: 110, h: 150 },
    { x: 110, w: 80, h: 210 },
    { x: 190, w: 130, h: 120 },
    { x: 320, w: 90, h: 180 },
    { x: 560, w: 120, h: 140 },
    { x: 680, w: 70, h: 220 },
    { x: 750, w: 140, h: 160 },
    { x: 1010, w: 100, h: 190 },
    { x: 1110, w: 90, h: 130 },
  ];
  for (const b of buildings) for (let wx = b.x + 14; wx < b.x + b.w - 14; wx += 26) for (let wy = 260 - b.h + 18; wy < 230; wy += 30) windows.push([wx, wy]);
  return (
    <svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMax slice" className={className} aria-hidden>
      <rect width="1200" height="420" fill="#33062a" />
      {[...Array(26)].map((_, i) => (
        <circle key={i} cx={(i * 197) % 1200} cy={20 + ((i * 53) % 90)} r={i % 4 ? 1.4 : 2.2} fill="#fff0d9" className={s.twinkle} style={{ animationDelay: `${-(i % 7) * 0.4}s` }} />
      ))}
      <circle cx="930" cy="64" r="26" fill="#fff0d9" />
      <circle cx="942" cy="56" r="24" fill="#33062a" />
      {buildings.map((b) => (
        <rect key={b.x} x={b.x} y={260 - b.h} width={b.w} height={b.h} fill="#470937" stroke={INK} strokeWidth="3" />
      ))}
      {windows.map(([wx, wy], i) => (
        <rect key={i} x={wx} y={wy} width="12" height="14" fill={i % 5 === 0 ? "#57113f" : "#f4d06f"} className={i % 3 === 0 ? s.window : undefined} style={{ animationDelay: `${-(i % 9) * 0.7}s` }} />
      ))}
      {/* venue with a marquee sign */}
      <rect x="420" y="118" width="140" height="142" fill="#6e1d59" stroke={INK} strokeWidth="3" />
      <rect x="430" y="100" width="120" height="34" rx="6" fill="#ff6b00" stroke={INK} strokeWidth="3" />
      <text x="490" y="123" textAnchor="middle" fontFamily="ui-sans-serif, system-ui" fontWeight="800" fontSize="17" fill={INK}>
        TONITE
      </text>
      {[438, 452, 466, 480, 494, 508, 522, 536].map((x, i) => (
        <circle key={x} cx={x} cy="140" r="3" fill="#f4d06f" className={s.twinkle} style={{ animationDelay: `${-i * 0.2}s` }} />
      ))}
      <rect x="470" y="190" width="40" height="70" rx="4" fill="#f4d06f" stroke={INK} strokeWidth="3" />
      {/* street */}
      <rect y="260" width="1200" height="64" fill="#f4d06f" stroke={INK} strokeWidth="3" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path key={i} d={`M${80 + i * 220} 262 L${130 + i * 220} 322`} stroke={INK} strokeWidth="2.5" />
      ))}
      <rect y="324" width="1200" height="96" fill="#57113f" />
      {/* people */}
      <StubG x={150} y={130} scale={0.85} color="#f1dce6" mood="happy" />
      <StubG x={640} y={122} scale={0.9} color="#fff0d9" mood="wow" wave />
      <StubG x={1040} y={130} scale={0.85} color="#ff6b00" mood="happy" armUp />
      {/* scooter rider crossing */}
      <g className={s.ride}>
        <g transform="translate(0 196)">
          <StubG x={10} y={-6} scale={0.62} legs={false} color="#f4d06f" mood="happy" />
          <path d="M20 66 H96 L104 44" stroke={INK} strokeWidth="5" fill="none" />
          <rect x="22" y="56" width="72" height="12" rx="6" fill="#ff6b00" stroke={INK} strokeWidth="3" />
          <circle cx="30" cy="74" r="10" fill={INK} />
          <circle cx="88" cy="74" r="10" fill={INK} />
        </g>
      </g>
    </svg>
  );
}
