import { Dance, Food, Pickleball } from "./activities";
import { CouchScene, INK, StageScene, StubG } from "./mascot";
import s from "./v2.module.css";

/**
 * Round 300 x 300 scenes for the "instead of X… go do Y" comic panels.
 * Stay-in scenes are cosy and a bit flat; going-out scenes are bright and moving.
 */

const ORANGE = "#ff6b00";
const CREAM = "#fff0d9";
const PLUM = "#470937";
const YELLOW = "#f4d06f";
const arm = { stroke: INK, strokeWidth: 4, fill: "none", strokeLinecap: "round" } as const;
const at = (x: number, y: number) => ({ transformOrigin: `${x}px ${y}px`, transformBox: "view-box" }) as const;

type SceneProps = { className?: string };

function Frame({ className, bg, children }: SceneProps & { bg: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 300 300" className={className} aria-hidden>
      <rect width="300" height="300" fill={bg} />
      <g strokeLinecap="round" strokeLinejoin="round">{children}</g>
    </svg>
  );
}

/* ───────────── Staying in ───────────── */

/** Beanbag in front of the TV, the next episode already counting down. */
export function TvScene({ className }: SceneProps) {
  return (
    <Frame className={className} bg="#2a0620">
      {/* light from the screen */}
      <path d="M178 90 L178 146 L40 250 L40 120 Z" fill="#7fc8e8" opacity="0.13" className={s.glow} />
      {/* framed poster */}
      <rect x="34" y="40" width="46" height="58" fill={PLUM} stroke={INK} strokeWidth="3" />
      <circle cx="57" cy="62" r="10" fill={ORANGE} opacity="0.7" />
      <path d="M40 92 L52 76 L62 86 L68 80 L76 92 Z" fill={YELLOW} opacity="0.6" />
      {/* TV + cabinet */}
      <rect x="160" y="168" width="130" height="62" rx="6" fill="#6e1d59" stroke={INK} strokeWidth="3" />
      <path d="M225 172 V226 M178 198 H208 M242 198 H272" stroke={INK} strokeWidth="2.5" />
      <path d="M212 156 L206 168 M240 156 L246 168" stroke={INK} strokeWidth="4" />
      <rect x="168" y="80" width="116" height="78" rx="6" fill={INK} />
      <rect x="176" y="88" width="100" height="62" rx="3" fill="#7fc8e8" className={s.glow} />
      <text x="226" y="112" textAnchor="middle" fontFamily="ui-sans-serif, system-ui" fontWeight="700" fontSize="9" fill={INK}>
        NEXT EPISODE IN
      </text>
      <text x="226" y="138" textAnchor="middle" fontFamily="ui-sans-serif, system-ui" fontWeight="800" fontSize="22" fill={INK} className={s.twinkle}>
        5
      </text>
      {/* beanbag, mascot sunk into it, remote up */}
      <ellipse cx="96" cy="214" rx="74" ry="42" fill={ORANGE} stroke={INK} strokeWidth="3.5" />
      <StubG x={42} y={108} scale={0.88} legs={false} mood="meh" color="#f1dce6" armUp />
      <rect x="140" y="128" width="10" height="22" rx="3" fill={INK} transform="rotate(18 145 139)" />
      <circle cx="146" cy="132" r="1.8" fill="#e0453a" />
      <path d="M30 228 Q96 250 162 228 Q160 258 96 262 Q32 258 30 228 Z" fill="#e05f00" stroke={INK} strokeWidth="3.5" />
      {/* floor + empty chips packet */}
      <rect y="262" width="300" height="38" fill="#57113f" stroke={INK} strokeWidth="3" />
      <path d="M194 262 L200 240 L224 244 L222 262 Z" fill={YELLOW} stroke={INK} strokeWidth="2.5" />
      <circle cx="232" cy="258" r="2.5" fill="#c9822b" />
      <circle cx="186" cy="259" r="2" fill="#c9822b" />
    </Frame>
  );
}

/** Sitting up in bed at 1:47 am, phone in one hand, cold noodles on the nightstand. */
export function BedScene({ className }: SceneProps) {
  return (
    <Frame className={className} bg="#3b0a30">
      {/* window */}
      <rect x="64" y="26" width="78" height="66" rx="5" fill="#1f0318" stroke={INK} strokeWidth="3" />
      <path d="M103 26 V92 M64 59 H142" stroke={INK} strokeWidth="3" />
      <circle cx="124" cy="42" r="8" fill={CREAM} />
      <circle cx="78" cy="78" r="1.5" fill={CREAM} className={s.twinkle} />
      {/* clock */}
      <rect x="210" y="40" width="70" height="34" rx="6" fill={INK} stroke={INK} strokeWidth="3" />
      <text x="245" y="64" textAnchor="middle" fontFamily="ui-monospace, monospace" fontWeight="700" fontSize="19" fill={ORANGE} className={s.glow}>
        1:47
      </text>
      {/* headboard + pillow */}
      <rect x="24" y="118" width="22" height="134" rx="8" fill="#5a1247" stroke={INK} strokeWidth="3.5" />
      <rect x="42" y="150" width="60" height="30" rx="12" fill={CREAM} stroke={INK} strokeWidth="3" />
      {/* mascot sitting up, phone glowing */}
      <StubG x={50} y={86} scale={0.9} legs={false} mood="meh" color={ORANGE} armUp />
      <g transform="translate(160 110) rotate(12)">
        <rect x="-9" y="-16" width="20" height="32" rx="4" fill={INK} />
        <rect x="-6" y="-12" width="14" height="23" rx="2" fill={CREAM} className={s.glow} />
        <path d="M-3 -7 H5 M-3 -2 H5 M-3 3 H3" stroke={INK} strokeWidth="1.8" className={s.scroll} />
      </g>
      {/* blanket over the lap */}
      <path d="M40 186 Q60 166 100 172 Q170 178 232 172 V240 H40 Z" fill="#c9b8d6" stroke={INK} strokeWidth="3.5" />
      <path d="M70 196 H210 M60 216 H220" stroke={INK} strokeWidth="2" strokeDasharray="6 8" opacity="0.35" />
      <path d="M44 240 V262 M226 240 V262" stroke={INK} strokeWidth="5" />
      {/* nightstand with noodles going cold */}
      <rect x="238" y="182" width="52" height="70" rx="4" fill="#6e1d59" stroke={INK} strokeWidth="3" />
      <path d="M238 214 H290" stroke={INK} strokeWidth="2.5" />
      <path d="M250 156 H278 L274 182 H254 Z" fill={CREAM} stroke={INK} strokeWidth="3" />
      <path d="M252 164 H276" stroke="#e0453a" strokeWidth="4" />
      <path d="M262 156 L276 132 M268 156 L284 136" stroke={INK} strokeWidth="2.5" />
      <g stroke={CREAM} strokeWidth="2" fill="none" opacity="0.6">
        <path d="M258 148 Q254 140 260 132" className={s.floatUp} />
        <path d="M268 148 Q264 138 270 128" className={s.floatUp} style={{ animationDelay: "-1.5s" }} />
      </g>
      <rect y="252" width="300" height="48" fill="#2a0620" stroke={INK} strokeWidth="3" />
    </Frame>
  );
}

export { CouchScene };

/* ───────────── Going out ───────────── */

export { StageScene };

/** Floodlit pickleball court, mid-dink. */
export function PickleballScene({ className }: SceneProps) {
  return (
    <Frame className={className} bg={PLUM}>
      {/* chain-link fence */}
      <g stroke={CREAM} strokeWidth="1.2" opacity="0.15">
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d={`M${i * 24 - 60} 0 L${i * 24 + 100} 160 M${i * 24 + 40} 0 L${i * 24 - 120} 160`} />
        ))}
      </g>
      {/* floodlights */}
      {[46, 254].map((x, i) => (
        <g key={x}>
          <path d={`M${x} 26 V8`} stroke={INK} strokeWidth="4" />
          <rect x={x - 18} y="20" width="36" height="14" rx="3" fill={YELLOW} stroke={INK} strokeWidth="3" className={s.twinkle} style={{ animationDelay: `${-i}s` }} />
          <path d={`M${x - 16} 34 L${x - 60} 160 L${x + 60} 160 L${x + 16} 34 Z`} fill={YELLOW} opacity="0.08" />
        </g>
      ))}
      {/* court */}
      <rect y="150" width="300" height="150" fill="#2f9e8f" stroke={INK} strokeWidth="3" />
      <path d="M30 300 L70 168 H230 L270 300 Z" fill="#3e6fd0" stroke={CREAM} strokeWidth="3" />
      <path d="M150 168 V300 M56 214 H244" stroke={CREAM} strokeWidth="2.5" />
      {/* net */}
      <path d="M40 176 V150 M260 176 V150" stroke={INK} strokeWidth="4" />
      <rect x="40" y="150" width="220" height="16" fill={INK} opacity="0.25" />
      <path d="M40 150 H260" stroke={CREAM} strokeWidth="3" />
      <g transform="translate(78 96) scale(0.95)">
        <Pickleball />
      </g>
    </Frame>
  );
}

function Badminton() {
  return (
    <>
      <g stroke={INK} strokeWidth="4" fill="none">
        <path d="M48 98 L40 140" />
        <ellipse cx="36" cy="142" rx="9" ry="4" fill={INK} />
        <path d="M72 98 L82 138" />
        <ellipse cx="86" cy="140" rx="9" ry="4" fill={INK} />
      </g>
      <StubG legs={false} arms={false} mood="happy" color={CREAM} />
      <path d="M22 70 Q6 66 2 50" {...arm} />
      <path d="M98 66 Q114 54 116 36" {...arm} />
      <g transform="translate(116 36)">
        <g className={s.smash}>
          <path d="M0 0 L6 -30" stroke={INK} strokeWidth="5" />
          <ellipse cx="9" cy="-48" rx="13" ry="18" fill="none" stroke={INK} strokeWidth="3.5" transform="rotate(10 9 -48)" />
          <path d="M3 -62 L13 -33 M9 -66 L17 -36 M-1 -50 L20 -43 M0 -58 L19 -52" stroke={INK} strokeWidth="1" opacity="0.5" />
        </g>
      </g>
      <g className={s.shuttle}>
        <g transform="translate(150 -6) rotate(-30)">
          <path d="M-7 -14 L7 -14 L3 0 L-3 0 Z" fill={CREAM} stroke={INK} strokeWidth="2" />
          <path d="M-3 -14 L-1 0 M3 -14 L1 0" stroke={INK} strokeWidth="1" opacity="0.5" />
          <circle cy="3" r="4" fill={ORANGE} stroke={INK} strokeWidth="2" />
        </g>
      </g>
    </>
  );
}

/** Indoor hall, wooden floor, a high clear on its way over the net. */
export function BadmintonScene({ className }: SceneProps) {
  return (
    <Frame className={className} bg={YELLOW}>
      {/* hall windows */}
      {[40, 130, 220].map((x) => (
        <g key={x}>
          <rect x={x} y="28" width="50" height="34" rx="3" fill="#fff8e8" stroke={INK} strokeWidth="3" />
          <path d={`M${x + 25} 28 V62`} stroke={INK} strokeWidth="2.5" />
        </g>
      ))}
      <path d="M0 92 H300" stroke={INK} strokeWidth="2.5" opacity="0.3" />
      {/* wooden floor */}
      <rect y="170" width="300" height="130" fill="#d99a4e" stroke={INK} strokeWidth="3" />
      {[196, 228, 264].map((y) => (
        <path key={y} d={`M0 ${y} H300`} stroke={INK} strokeWidth="1.5" opacity="0.25" />
      ))}
      <path d="M20 300 L60 180 H240 L280 300 Z" fill="#3c8d5a" stroke={CREAM} strokeWidth="3" />
      <path d="M150 180 V300 M48 222 H252" stroke={CREAM} strokeWidth="2.5" />
      {/* tall net */}
      <path d="M34 190 V112 M266 190 V112" stroke={INK} strokeWidth="4" />
      <rect x="34" y="112" width="232" height="30" fill={INK} opacity="0.15" />
      <g stroke={INK} strokeWidth="1" opacity="0.35">
        {Array.from({ length: 23 }, (_, i) => (
          <path key={i} d={`M${44 + i * 10} 112 V142`} />
        ))}
      </g>
      <path d="M34 112 H266" stroke={CREAM} strokeWidth="4" />
      <g transform="translate(86 112) scale(0.92)">
        <Badminton />
      </g>
    </Frame>
  );
}

/** Go-karting at night: curbs streaming past, flag waving. */
export function KartScene({ className }: SceneProps) {
  return (
    <Frame className={className} bg={PLUM}>
      {/* grandstand lights */}
      {[30, 70, 110, 150, 190, 230, 270].map((x, i) => (
        <circle key={x} cx={x} cy="52" r="4" fill={YELLOW} className={s.twinkle} style={{ animationDelay: `${-i * 0.3}s` }} />
      ))}
      <rect y="64" width="300" height="40" fill="#57113f" stroke={INK} strokeWidth="3" />
      {/* checkered flag */}
      <g className={s.sway} style={at(262, 140)}>
        <path d="M262 140 V22" stroke={INK} strokeWidth="4" />
        <rect x="262" y="22" width="30" height="22" fill={CREAM} stroke={INK} strokeWidth="2.5" />
        <path d="M262 22 h7.5 v5.5 h-7.5 Z M277 22 h7.5 v5.5 h-7.5 Z M269.5 27.5 h7.5 v5.5 h-7.5 Z M284.5 27.5 h7.5 v5.5 h-7.5 Z M262 33 h7.5 v5.5 h-7.5 Z M277 33 h7.5 v5.5 h-7.5 Z M269.5 38.5 h7.5 v5.5 h-7.5 Z M284.5 38.5 h7.5 v5.5 h-7.5 Z" fill={INK} />
      </g>
      {/* track with curbs streaming past */}
      <rect y="140" width="300" height="160" fill="#3a2433" stroke={INK} strokeWidth="3" />
      <g className={s.curb}>
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x={i * 40 - 40} y="140" width="20" height="12" fill={i % 2 ? "#e0453a" : CREAM} />
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={`b${i}`} x={i * 40 - 20} y="140" width="20" height="12" fill={i % 2 ? CREAM : "#e0453a"} />
        ))}
        {Array.from({ length: 7 }, (_, i) => (
          <rect key={`d${i}`} x={i * 80 - 40} y="268" width="40" height="6" rx="3" fill={CREAM} opacity="0.6" />
        ))}
      </g>
      {/* speed lines */}
      <g stroke={CREAM} strokeWidth="3" className={s.speed}>
        <path d="M14 170 H54" />
        <path d="M4 196 H40" />
        <path d="M20 222 H58" />
      </g>
      {/* the kart */}
      <g className={s.bob} style={{ animationDuration: "0.5s" }}>
        <StubG x={84} y={92} scale={0.78} legs={false} arms={false} mood="wow" color={ORANGE} />
        {/* helmet stripe */}
        <path d="M104 106 Q130 92 156 106" stroke={CREAM} strokeWidth="5" fill="none" />
        <path d="M104 150 Q130 160 168 164" {...arm} />
        <path d="M160 148 Q170 156 178 164" {...arm} />
        <ellipse cx="180" cy="168" rx="5" ry="10" fill="none" stroke={INK} strokeWidth="4" />
        <path d="M66 204 Q64 176 92 174 H196 L236 186 Q248 196 238 208 H72 Z" fill={YELLOW} stroke={INK} strokeWidth="3.5" />
        <circle cx="118" cy="192" r="10" fill={CREAM} stroke={INK} strokeWidth="2.5" />
        <text x="118" y="197" textAnchor="middle" fontFamily="ui-sans-serif, system-ui" fontWeight="800" fontSize="13" fill={INK}>
          7
        </text>
        <path d="M56 182 H76 V172" stroke={INK} strokeWidth="4" fill="none" />
      </g>
      {[96, 214].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="218" r="19" fill={INK} />
          <g className={s.spin} style={{ ...at(cx, 218), animationDuration: "0.4s" }}>
            <circle cx={cx} cy="218" r="8" fill="#8a7a86" />
            <path d={`M${cx - 8} 218 H${cx + 8} M${cx} 210 V226`} stroke={INK} strokeWidth="2.5" />
          </g>
        </g>
      ))}
    </Frame>
  );
}

/** Pottery studio: the wheel spinning, clay wobbling, hands in it. */
export function PotteryScene({ className }: SceneProps) {
  return (
    <Frame className={className} bg="#ffd2b0">
      {/* shelf of wonky pots */}
      <path d="M20 96 H280" stroke={INK} strokeWidth="5" />
      <path d="M44 96 Q36 80 46 66 H62 Q72 80 64 96 Z" fill="#c9822b" stroke={INK} strokeWidth="3" />
      <path d="M92 96 L88 74 H118 L114 96 Z" fill="#3e6fd0" stroke={INK} strokeWidth="3" />
      <path d="M150 96 Q140 84 150 74 Q146 62 156 56 Q168 62 162 74 Q172 84 162 96 Z" fill="#2f9e8f" stroke={INK} strokeWidth="3" />
      <path d="M200 96 Q192 72 214 70 Q236 72 226 96 Z" fill="#e0569b" stroke={INK} strokeWidth="3" />
      <path d="M248 96 V78 H270 V96" fill={CREAM} stroke={INK} strokeWidth="3" />
      {/* mascot leaning in, a bit muddy */}
      <StubG x={88} y={58} scale={0.95} legs={false} arms={false} mood="happy" color={CREAM} />
      <g fill="#a8642a">
        <circle cx="120" cy="140" r="4" />
        <circle cx="168" cy="126" r="3" />
        <circle cx="152" cy="148" r="2.5" />
      </g>
      <path d="M109 125 Q104 160 126 186" {...arm} />
      <path d="M181 125 Q190 160 174 186" {...arm} />
      {/* wheel */}
      <path d="M96 222 H204 L192 270 H108 Z" fill="#6e1d59" stroke={INK} strokeWidth="3.5" />
      <ellipse cx="150" cy="216" rx="64" ry="12" fill="#c9b8d6" stroke={INK} strokeWidth="3" />
      <g className={s.speed} style={{ animationDuration: "0.6s" }}>
        <path d="M110 216 H126 M160 220 H178" stroke={INK} strokeWidth="2" opacity="0.4" />
      </g>
      {/* clay, wobbling */}
      <g className={s.wobble} style={at(150, 212)}>
        <path d="M124 212 Q118 196 130 186 Q136 178 130 168 H170 Q164 178 170 186 Q182 196 176 212 Z" fill="#c9822b" stroke={INK} strokeWidth="3" />
        <path d="M134 198 Q150 202 166 198" stroke={INK} strokeWidth="1.8" fill="none" opacity="0.35" />
      </g>
      {/* hands on the clay */}
      <circle cx="127" cy="188" r="6" fill="#c9822b" stroke={INK} strokeWidth="2.5" />
      <circle cx="173" cy="188" r="6" fill="#c9822b" stroke={INK} strokeWidth="2.5" />
      {/* splatter */}
      <g fill="#a8642a">
        <circle cx="96" cy="200" r="2.5" className={s.pop} />
        <circle cx="206" cy="196" r="2" className={s.pop} style={{ animationDelay: "-0.5s" }} />
      </g>
      <rect y="270" width="300" height="30" fill="#e3b45a" stroke={INK} strokeWidth="3" />
    </Frame>
  );
}

/** Dinner at the new place round the corner. */
export function DinnerScene({ className }: SceneProps) {
  return (
    <Frame className={className} bg="#9e2a0e">
      {/* string lights */}
      <path d="M0 34 Q75 64 150 38 T300 40" stroke={INK} strokeWidth="2" fill="none" />
      {[20, 58, 96, 134, 172, 212, 250, 286].map((x, i) => (
        <circle key={x} cx={x} cy={i % 2 ? 48 : 44} r="5" fill={i % 3 ? YELLOW : CREAM} className={s.twinkle} style={{ animationDelay: `${-i * 0.35}s` }} />
      ))}
      {/* neon sign */}
      <rect x="198" y="74" width="78" height="40" rx="8" fill="#1f0318" stroke={INK} strokeWidth="3" />
      <text x="237" y="101" textAnchor="middle" fontFamily="ui-sans-serif, system-ui" fontWeight="800" fontSize="16" fill="#ff7ab8" className={s.glow}>
        OPEN
      </text>
      {/* tiles */}
      <rect y="150" width="300" height="90" fill="#7a1f0a" />
      <g stroke={INK} strokeWidth="1.5" opacity="0.25">
        {[170, 190, 210, 230].map((y) => (
          <path key={y} d={`M0 ${y} H300`} />
        ))}
      </g>
      <g transform="translate(60 86) scale(0.95)">
        <Food />
      </g>
      {/* table */}
      <rect x="10" y="232" width="280" height="18" rx="6" fill={CREAM} stroke={INK} strokeWidth="3.5" />
      <path d="M40 250 V300 M260 250 V300" stroke={INK} strokeWidth="6" />
      {/* bowl of noodles on the table */}
      <path d="M206 214 H262 Q260 234 234 234 Q208 234 206 214 Z" fill="#3e6fd0" stroke={INK} strokeWidth="3" />
      <path d="M212 214 Q222 204 234 212 Q246 204 256 214" stroke={YELLOW} strokeWidth="4" fill="none" />
      <path d="M240 212 L266 184 M246 214 L274 190" stroke={INK} strokeWidth="2.5" />
      <g stroke={CREAM} strokeWidth="2" fill="none" opacity="0.6">
        <path d="M224 202 Q220 194 226 186" className={s.floatUp} />
      </g>
    </Frame>
  );
}

/** House party: beams sweeping, floor tiles flashing. */
export function PartyScene({ className }: SceneProps) {
  const tiles: [number, number, string][] = [];
  const colors = [ORANGE, "#e0569b", YELLOW, "#3e6fd0", "#2f9e8f"];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) tiles.push([c * 50, 250 + r * 25, colors[(r * 2 + c) % colors.length]]);
  return (
    <Frame className={className} bg="#1f0318">
      {/* beams */}
      {[
        { x: 40, c: "#e0569b", d: "0s" },
        { x: 150, c: YELLOW, d: "-1.6s" },
        { x: 260, c: "#3e6fd0", d: "-3.2s" },
      ].map((b) => (
        <g key={b.x} className={s.sway} style={{ ...at(b.x, 0), animationDelay: b.d }}>
          <path d={`M${b.x - 8} 0 H${b.x + 8} L${b.x + 50} 260 H${b.x - 50} Z`} fill={b.c} opacity="0.2" />
        </g>
      ))}
      {/* disco ball string from the ceiling */}
      <path d="M60 0 V96" stroke={INK} strokeWidth="2" />
      {/* speakers */}
      {[14, 248].map((x) => (
        <g key={x}>
          <rect x={x} y="160" width="38" height="90" rx="5" fill="#57113f" stroke={INK} strokeWidth="3" />
          <circle cx={x + 19} cy="186" r="9" fill={INK} />
          <circle cx={x + 19} cy="222" r="13" fill={INK} className={s.pulse} style={at(x + 19, 222)} />
        </g>
      ))}
      {/* flashing floor */}
      {tiles.map(([x, y, c], i) => (
        <rect key={i} x={x} y={y} width="50" height="25" fill={c} stroke={INK} strokeWidth="2.5" className={s.window} style={{ animationDelay: `${-(i % 5) * 1.1}s`, animationDuration: "2.4s" }} />
      ))}
      <g transform="translate(90 96) scale(0.95)">
        <Dance />
      </g>
      {/* confetti */}
      {[
        [110, 30, ORANGE],
        [200, 46, YELLOW],
        [240, 120, "#e0569b"],
        [30, 130, "#2f9e8f"],
      ].map(([x, y, c], i) => (
        <rect key={i} x={x as number} y={y as number} width="6" height="10" rx="1.5" fill={c as string} stroke={INK} strokeWidth="1.5" className={s.floatUp} style={{ animationDelay: `${-i * 0.7}s` }} />
      ))}
    </Frame>
  );
}
