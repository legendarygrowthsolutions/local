import type { SportArtId, SportTheme } from "@/lib/sports/themes";

/** The drawing in a themed sports header. Line art in the theme's accent, sized by its container. */
export function SportArt({ theme, className }: { theme: SportTheme; className?: string }) {
  const Art = ART[theme.art];
  return <Art line={theme.colors.accent} fill={theme.colors.soft} className={className} />;
}

type ArtProps = { line: string; fill: string; className?: string };

/** Shared frame: a 44 × 20 unit court (10 units per foot or similar), tilted a little, with room around it. */
function Frame({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <svg viewBox="-30 -30 500 260" className={className} aria-hidden fill="none">
      {children}
    </svg>
  );
}
const TILT = "rotate(-8 220 100)";

/** A dotted flight path. */
const Arc = ({ d }: { d: string }) => <path d={d} stroke="#fff" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />;

/** Five-a-side turf, about 40 × 20 m: mown stripes, halfway line, centre circle, boxes and goals. A ball on its way. */
function FootballTurf({ line, fill, className }: ArtProps) {
  return (
    <Frame className={className}>
      <g transform={TILT}>
        <rect x="0" y="0" width="440" height="200" rx="3" fill={fill} />
        {[0, 2, 4, 6, 8, 10].map((i) => (
          <rect key={i} x={i * 40} y="0" width="40" height="200" fill="#000" opacity="0.07" />
        ))}
        <g stroke="#fff" strokeWidth="3" opacity="0.95">
          <rect x="0" y="0" width="440" height="200" rx="3" />
          <line x1="220" y1="0" x2="220" y2="200" />
          <circle cx="220" cy="100" r="32" />
          <rect x="0" y="50" width="56" height="100" />
          <rect x="384" y="50" width="56" height="100" />
        </g>
        <circle cx="220" cy="100" r="4" fill="#fff" />
        <g stroke={line} strokeWidth="4">
          <rect x="-12" y="78" width="12" height="44" />
          <rect x="440" y="78" width="12" height="44" />
        </g>
      </g>
      <Arc d="M140 170 Q 250 20 400 80" />
      <g transform="translate(140 170)">
        <circle r="15" fill="#fff" />
        <path d="M0 -6 L6 -2 L4 5 L-4 5 L-6 -2 Z" fill="#111" />
        <g stroke="#111" strokeWidth="1.4">
          <line x1="0" y1="-6" x2="0" y2="-15" />
          <line x1="6" y1="-2" x2="14" y2="-5" />
          <line x1="4" y1="5" x2="9" y2="12" />
          <line x1="-4" y1="5" x2="-9" y2="12" />
          <line x1="-6" y1="-2" x2="-14" y2="-5" />
        </g>
      </g>
    </Frame>
  );
}

/** A netted box on turf with a pitch down the middle, creases and stumps, plus a bat and a ball. */
function CricketBox({ line, fill, className }: ArtProps) {
  return (
    <Frame className={className}>
      <defs>
        <pattern id="box-net" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0 H14 M0 0 V14" stroke="#fff" strokeWidth="1" opacity="0.18" />
        </pattern>
      </defs>
      <g transform={TILT}>
        <rect x="0" y="0" width="440" height="200" rx="6" fill="#2F7A3E" />
        <rect x="0" y="0" width="440" height="200" rx="6" fill="url(#box-net)" />
        <rect x="0" y="0" width="440" height="200" rx="6" stroke="#fff" strokeWidth="3" strokeDasharray="6 5" opacity="0.8" />
        <rect x="110" y="82" width="220" height="36" fill={line} opacity="0.95" />
        <g stroke="#fff" strokeWidth="2.5">
          <line x1="134" y1="74" x2="134" y2="126" />
          <line x1="306" y1="74" x2="306" y2="126" />
        </g>
        {[118, 322].map((x) => (
          <g key={x} fill="#fff">
            {[-7, 0, 7].map((dy) => (
              <rect key={dy} x={x - 1.5} y={100 + dy - 1.5} width="3" height="3" />
            ))}
          </g>
        ))}
      </g>
      {/* Bat */}
      <g transform="translate(380 150) rotate(-30)">
        <rect x="-11" y="-60" width="22" height="70" rx="6" fill={line} />
        <rect x="-4" y="8" width="8" height="34" rx="3" fill="#3A1214" opacity="0.85" />
      </g>
      {/* Just off the bat, heading for the roof net */}
      <Arc d="M345 95 Q 260 -10 160 20" />
      <g transform="translate(345 95)">
        <circle r="12" fill="#E0313A" stroke="#fff" strokeWidth="1.5" />
        <path d="M-8 -8 Q 0 0 8 8" stroke="#fff" strokeWidth="1.5" strokeDasharray="2 2" />
      </g>
    </Frame>
  );
}

/** A tennis court, 78 × 36 ft squeezed to the frame: doubles alleys, service boxes, centre marks and the net. */
function TennisCourt({ line, fill, className }: ArtProps) {
  return (
    <Frame className={className}>
      <g transform={TILT}>
        <rect x="0" y="0" width="440" height="200" rx="3" fill={fill} />
        <g stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.95">
          <rect x="0" y="0" width="440" height="200" rx="3" />
          <line x1="0" y1="25" x2="440" y2="25" />
          <line x1="0" y1="175" x2="440" y2="175" />
          <line x1="102" y1="25" x2="102" y2="175" />
          <line x1="338" y1="25" x2="338" y2="175" />
          <line x1="102" y1="100" x2="338" y2="100" />
          <line x1="0" y1="100" x2="8" y2="100" />
          <line x1="432" y1="100" x2="440" y2="100" />
        </g>
        <line x1="220" y1="-12" x2="220" y2="212" stroke="#fff" strokeWidth="5" strokeDasharray="2 5" strokeLinecap="round" />
        <circle cx="220" cy="-14" r="5" fill="#fff" />
        <circle cx="220" cy="214" r="5" fill="#fff" />
      </g>
      <Racket x={385} y={150} line={line} grip="#4A1C0E" />
      <Arc d="M115 160 Q 220 10 335 65" />
      <g transform="translate(115 160)">
        <circle r="13" fill={line} />
        <path d="M-10 -8 Q 0 0 -10 8 M10 -8 Q 0 0 10 8" stroke="#fff" strokeWidth="1.8" opacity="0.9" />
      </g>
    </Frame>
  );
}

/** A strung racket with an oval head (tennis). */
function Racket({ x, y, line, grip }: { x: number; y: number; line: string; grip: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(-35)`}>
      <ellipse cx="0" cy="-32" rx="28" ry="34" stroke={line} strokeWidth="6" />
      <g stroke={line} strokeWidth="1.2" opacity="0.55">
        {[-16, -8, 0, 8, 16].map((dx) => (
          <line key={`v${dx}`} x1={dx} y1={-32 - Math.sqrt(1 - (dx / 28) ** 2) * 33} x2={dx} y2={-32 + Math.sqrt(1 - (dx / 28) ** 2) * 33} />
        ))}
        {[-52, -42, -32, -22, -12].map((dy) => (
          <line key={`h${dy}`} x1={-Math.sqrt(1 - ((dy + 32) / 34) ** 2) * 27} y1={dy} x2={Math.sqrt(1 - ((dy + 32) / 34) ** 2) * 27} y2={dy} />
        ))}
      </g>
      <path d="M-6 0 L-3 18 L3 18 L6 0" stroke={line} strokeWidth="4" />
      <rect x="-5" y="18" width="10" height="36" rx="4" fill={grip} opacity="0.85" />
    </g>
  );
}

/** A padel court, 20 × 10 m: glass back walls, service lines 6.95 m from the net, centre line between them. */
function PadelCourt({ line, fill, className }: ArtProps) {
  return (
    <Frame className={className}>
      <g transform={TILT}>
        <rect x="0" y="0" width="440" height="200" rx="3" fill={fill} />
        {/* Glass walls: full at the ends, part way along the sides */}
        <g stroke="#E6FBFF" strokeWidth="9" opacity="0.35" strokeLinecap="round">
          <path d="M88 0 H0 V200 H88" />
          <path d="M352 0 H440 V200 H352" />
        </g>
        <g stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.95">
          <rect x="0" y="0" width="440" height="200" rx="3" />
          <line x1="67" y1="0" x2="67" y2="200" />
          <line x1="373" y1="0" x2="373" y2="200" />
          <line x1="67" y1="100" x2="373" y2="100" />
        </g>
        <line x1="220" y1="-12" x2="220" y2="212" stroke={line} strokeWidth="5" strokeDasharray="2 5" strokeLinecap="round" />
        <circle cx="220" cy="-14" r="5" fill={line} />
        <circle cx="220" cy="214" r="5" fill={line} />
      </g>
      {/* Padel racket: solid, perforated, with a short handle */}
      <g transform="translate(385 150) rotate(-35)">
        <path d="M0 -70 C 26 -70 30 -44 28 -30 C 26 -12 12 0 6 4 L-6 4 C -12 0 -26 -12 -28 -30 C -30 -44 -26 -70 0 -70 Z" fill={line} />
        {[
          [-12, -52],
          [0, -56],
          [12, -52],
          [-14, -38],
          [0, -40],
          [14, -38],
          [-8, -24],
          [8, -24],
        ].map(([cx, cy]) => (
          <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="2.6" fill="#0A3E46" opacity="0.55" />
        ))}
        <rect x="-5" y="4" width="10" height="36" rx="4" fill="#0A3E46" opacity="0.85" />
      </g>
      <Arc d="M115 160 Q 220 10 335 65" />
      <g transform="translate(115 160)">
        <circle r="12" fill={line} />
        <path d="M-9 -7 Q 0 0 -9 7 M9 -7 Q 0 0 9 7" stroke="#fff" strokeWidth="1.6" opacity="0.9" />
      </g>
    </Frame>
  );
}

/** A table-tennis table from above, 9 × 5 ft: white edges, centre line, the net, and two bats. */
function TableTennisTable({ line, fill, className }: ArtProps) {
  return (
    <Frame className={className}>
      <g transform="rotate(-8 220 110)">
        <rect x="20" y="0" width="400" height="222" rx="4" fill={fill} />
        <g stroke="#fff" strokeWidth="4">
          <rect x="20" y="0" width="400" height="222" rx="4" />
          <line x1="20" y1="111" x2="420" y2="111" strokeWidth="2" />
        </g>
        <line x1="220" y1="-14" x2="220" y2="236" stroke="#fff" strokeWidth="6" strokeDasharray="3 4" opacity="0.9" />
        <rect x="214" y="-20" width="12" height="10" rx="2" fill="#fff" />
        <rect x="214" y="232" width="12" height="10" rx="2" fill="#fff" />
      </g>
      {/* Bats: red and black rubbers */}
      <g transform="translate(395 158) rotate(-30)">
        <circle cx="0" cy="-26" r="27" fill={line} />
        <rect x="-6" y="-2" width="12" height="38" rx="4" fill="#C98E52" />
      </g>
      <g transform="translate(70 60) rotate(150)">
        <circle cx="0" cy="-26" r="22" fill="#0E0F12" stroke="#fff" strokeWidth="1.5" opacity="0.9" />
        <rect x="-5" y="-6" width="10" height="32" rx="4" fill="#C98E52" />
      </g>
      <Arc d="M120 130 Q 230 30 340 120" />
      <circle cx="210" cy="78" r="7" fill="#fff" />
    </Frame>
  );
}

/** A snooker table: wooden rails, six pockets, the baulk line and D, the pack of reds, and a cue lined up on the white. */
function SnookerTable({ line, fill, className }: ArtProps) {
  const reds = [0, 1, 2, 3].flatMap((row) => Array.from({ length: row + 1 }, (_, i) => [312 + row * 13, 100 + (i - row / 2) * 14.5]));
  return (
    <Frame className={className}>
      <g transform={TILT}>
        <rect x="-8" y="-8" width="456" height="216" rx="14" fill="#5A3317" />
        <rect x="6" y="6" width="428" height="188" rx="4" fill={fill} />
        {[
          [8, 8],
          [220, 4],
          [432, 8],
          [8, 192],
          [220, 196],
          [432, 192],
        ].map(([cx, cy]) => (
          <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="10" fill="#0A0A0A" />
        ))}
        <g stroke="#fff" strokeWidth="1.8" opacity="0.7">
          <line x1="96" y1="6" x2="96" y2="194" />
          <path d="M96 70 A30 30 0 0 0 96 130" />
        </g>
        {reds.map(([cx, cy]) => (
          <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="6.5" fill="#D1262F" />
        ))}
        <circle cx="296" cy="100" r="6.5" fill="#F27BB5" />
        <circle cx="400" cy="100" r="6.5" fill="#111" stroke="#fff" strokeWidth="0.8" />
        <circle cx="220" cy="100" r="6.5" fill="#2A63D4" />
        <circle cx="96" cy="70" r="6.5" fill="#F3D34A" />
        <circle cx="96" cy="100" r="6.5" fill="#8A5A2B" />
        <circle cx="96" cy="130" r="6.5" fill="#2E9E4F" />
        <circle cx="150" cy="118" r="6.5" fill="#fff" />
        {/* Cue, lined up on the white and aimed at the pack */}
        <line x1="138" y1="124" x2="-20" y2="196" stroke={line} strokeWidth="7" strokeLinecap="round" />
        <line x1="138" y1="124" x2="118" y2="133" stroke="#F4E9D0" strokeWidth="5" strokeLinecap="round" />
      </g>
    </Frame>
  );
}

/** A kart track loop with red-and-white kerbs, a centre line, the start grid and a chequered flag. */
function KartTrack({ className }: ArtProps) {
  const track = "M70 120 C 70 30, 200 20, 260 60 S 420 70, 420 130 S 330 210, 240 170 S 70 210, 70 120 Z";
  return (
    <Frame className={className}>
      <g transform={TILT}>
        {/* Red-and-white kerbs either side of the asphalt */}
        <path d={track} stroke="#fff" strokeWidth="50" strokeLinejoin="round" />
        <path d={track} stroke="#E23B32" strokeWidth="50" strokeDasharray="12 12" />
        <path d={track} stroke="#4A4C55" strokeWidth="40" strokeLinejoin="round" />
        <path d={track} stroke="#fff" strokeWidth="2" strokeDasharray="12 12" opacity="0.75" />
        {/* Start line */}
        <g transform="translate(70 120)">
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={-20 + i * 8} y="-4" width="8" height="8" fill={i % 2 ? "#111" : "#fff"} />
          ))}
        </g>
      </g>
      {/* Chequered flag */}
      <g transform="translate(330 -6) rotate(10)">
        <rect x="-3" y="0" width="5" height="110" rx="2" fill="#ddd" />
        {[0, 1, 2, 3].flatMap((r) =>
          [0, 1, 2, 3, 4].map((c) => <rect key={`${r}${c}`} x={2 + c * 13} y={r * 12} width="13" height="12" fill={(r + c) % 2 ? "#111" : "#fff"} />),
        )}
      </g>
    </Frame>
  );
}

/**
 * A pickleball court from above, to scale: 44 × 20 ft, a 7 ft non-volley zone ("the kitchen") either side of
 * the net, and a centre line splitting each service court. Plus a paddle and a ball mid-rally.
 */
function PickleballCourt({ line, fill, className }: ArtProps) {
  // 10 units per foot.
  return (
    <svg viewBox="-30 -30 500 260" className={className} aria-hidden fill="none">
      <g transform="rotate(-8 220 100)">
        <rect x="0" y="0" width="440" height="200" rx="4" fill={fill} />
        {/* Kitchens */}
        <rect x="150" y="0" width="140" height="200" fill={line} opacity="0.12" />
        <g stroke={line} strokeWidth="3" strokeLinecap="round">
          <rect x="0" y="0" width="440" height="200" rx="4" />
          <line x1="150" y1="0" x2="150" y2="200" />
          <line x1="290" y1="0" x2="290" y2="200" />
          <line x1="0" y1="100" x2="150" y2="100" />
          <line x1="290" y1="100" x2="440" y2="100" />
        </g>
        {/* Net */}
        <line x1="220" y1="-14" x2="220" y2="214" stroke="#fff" strokeWidth="5" strokeDasharray="2 6" strokeLinecap="round" opacity="0.9" />
        <circle cx="220" cy="-16" r="5" fill="#fff" />
        <circle cx="220" cy="216" r="5" fill="#fff" />
      </g>
      {/* Paddle */}
      <g transform="translate(372 150) rotate(28)">
        <rect x="-26" y="-36" width="52" height="62" rx="22" fill={line} />
        <rect x="-7" y="22" width="14" height="34" rx="5" fill="#0B2442" opacity="0.85" />
      </g>
      {/* Ball, with its holes, and the arc it's on */}
      <path d="M118 150 Q 220 10 330 62" stroke="#fff" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <g transform="translate(118 150)">
        <circle r="13" fill={line} />
        {[
          [-5, -5],
          [5, -4],
          [0, 4],
          [-6, 5],
          [6, 5],
        ].map(([x, y]) => (
          <circle key={`${x}${y}`} cx={x} cy={y} r="2" fill="#0B2442" opacity="0.35" />
        ))}
      </g>
    </svg>
  );
}

/**
 * A badminton court from above, to scale: 44 × 20 ft doubles court, singles sidelines 1.5 ft in, short service
 * lines 6.5 ft from the net, doubles long service lines 2.5 ft inside the back, centre lines between them.
 * Plus a racket and a shuttle in flight.
 */
function BadmintonCourt({ line, fill, className }: ArtProps) {
  // 10 units per foot.
  return (
    <svg viewBox="-30 -30 500 260" className={className} aria-hidden fill="none">
      <g transform="rotate(-8 220 100)">
        <rect x="0" y="0" width="440" height="200" rx="3" fill={fill} />
        <g stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.95">
          <rect x="0" y="0" width="440" height="200" rx="3" />
          {/* Singles sidelines */}
          <line x1="0" y1="15" x2="440" y2="15" />
          <line x1="0" y1="185" x2="440" y2="185" />
          {/* Doubles long service lines */}
          <line x1="25" y1="0" x2="25" y2="200" />
          <line x1="415" y1="0" x2="415" y2="200" />
          {/* Short service lines */}
          <line x1="155" y1="0" x2="155" y2="200" />
          <line x1="285" y1="0" x2="285" y2="200" />
          {/* Centre lines */}
          <line x1="0" y1="100" x2="155" y2="100" />
          <line x1="285" y1="100" x2="440" y2="100" />
        </g>
        {/* Net, with its posts just outside the doubles sidelines */}
        <line x1="220" y1="-12" x2="220" y2="212" stroke={line} strokeWidth="5" strokeDasharray="2 5" strokeLinecap="round" />
        <circle cx="220" cy="-14" r="5" fill={line} />
        <circle cx="220" cy="214" r="5" fill={line} />
      </g>
      {/* Racket: oval head with strings, long shaft */}
      <g transform="translate(380 150) rotate(-35)">
        <ellipse cx="0" cy="-30" rx="24" ry="32" stroke={line} strokeWidth="5" />
        <g stroke={line} strokeWidth="1.2" opacity="0.6">
          {[-14, -7, 0, 7, 14].map((x) => (
            <line key={`v${x}`} x1={x} y1={-30 - Math.sqrt(1 - (x / 24) ** 2) * 31} x2={x} y2={-30 + Math.sqrt(1 - (x / 24) ** 2) * 31} />
          ))}
          {[-48, -39, -30, -21, -12].map((y) => (
            <line key={`h${y}`} x1={-Math.sqrt(1 - ((y + 30) / 32) ** 2) * 23} y1={y} x2={Math.sqrt(1 - ((y + 30) / 32) ** 2) * 23} y2={y} />
          ))}
        </g>
        <rect x="-3" y="2" width="6" height="46" rx="2" fill={line} />
        <rect x="-6" y="44" width="12" height="30" rx="5" fill="#0B3327" opacity="0.85" />
      </g>
      {/* Shuttle on its arc: cork nose leading, feathered skirt behind */}
      <path d="M110 160 Q 200 0 330 60" stroke="#fff" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" opacity="0.7" />
      <g transform="translate(110 160) rotate(-150)">
        <path d="M-9 0 L-20 -30 L20 -30 L9 0 Z" fill="#fff" opacity="0.95" />
        <g stroke={fill} strokeWidth="1.5" opacity="0.6">
          <line x1="-4" y1="0" x2="-9" y2="-30" />
          <line x1="4" y1="0" x2="9" y2="-30" />
          <line x1="-14" y1="-18" x2="14" y2="-18" />
        </g>
        <path d="M-9 0 a9 9 0 0 0 18 0 Z" fill={line} />
      </g>
    </svg>
  );
}

/** A speedball field from above: inflatable bunkers, the centre line, team flags at each end, and fresh paint splats. */
function PaintballField({ line, fill, className }: ArtProps) {
  const bunkers: [string, number, number][] = [
    ["dorito", 120, 40], ["can", 150, 100], ["dorito", 120, 160], ["snake", 220, 30],
    ["can", 220, 100], ["snake", 220, 170], ["dorito", 320, 40], ["can", 290, 100], ["dorito", 320, 160],
  ];
  const splat = (x: number, y: number, c: string, k = 1) => (
    <g key={`${x}${y}`} transform={`translate(${x} ${y}) scale(${k})`} fill={c}>
      <circle r="14" />
      <circle cx="14" cy="-9" r="5" />
      <circle cx="-16" cy="7" r="4.5" />
      <circle cx="7" cy="16" r="3.5" />
      <circle cx="-9" cy="-16" r="2.5" />
    </g>
  );
  return (
    <Frame className={className}>
      <g transform={TILT}>
        <rect x="0" y="0" width="440" height="200" rx="4" fill={fill} />
        <rect x="0" y="0" width="440" height="200" rx="4" stroke="#fff" strokeWidth="3" strokeDasharray="8 6" opacity="0.7" />
        <line x1="220" y1="0" x2="220" y2="200" stroke="#fff" strokeWidth="2" opacity="0.5" />
        {bunkers.map(([kind, x, y]) =>
          kind === "can" ? (
            <circle key={`${x}${y}`} cx={x} cy={y} r="13" fill="#2F86D6" stroke="#fff" strokeWidth="2" />
          ) : kind === "snake" ? (
            <rect key={`${x}${y}`} x={x - 40} y={y - 7} width="80" height="14" rx="7" fill="#F2C230" stroke="#fff" strokeWidth="2" />
          ) : (
            <path key={`${x}${y}`} d={`M${x} ${y - 14} L${x + 14} ${y + 10} L${x - 14} ${y + 10} Z`} fill="#E4572E" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
          ),
        )}
        {/* Team flags */}
        <g>
          <line x1="20" y1="80" x2="20" y2="120" stroke="#fff" strokeWidth="3" />
          <path d="M20 80 L44 88 L20 96 Z" fill="#2F86D6" />
          <line x1="420" y1="80" x2="420" y2="120" stroke="#fff" strokeWidth="3" />
          <path d="M420 80 L396 88 L420 96 Z" fill="#E4572E" />
        </g>
        {splat(260, 70, line, 0.8)}
        {splat(360, 130, "#C6F24A", 0.7)}
      </g>
      <Arc d="M190 160 Q 280 20 352 44" />
      {splat(362, 46, line)}
    </Frame>
  );
}

const ART: Record<SportArtId, (p: ArtProps) => React.ReactNode> = {
  pickleball: PickleballCourt,
  badminton: BadmintonCourt,
  football: FootballTurf,
  "box-cricket": CricketBox,
  tennis: TennisCourt,
  padel: PadelCourt,
  "table-tennis": TableTennisTable,
  "snooker-pool": SnookerTable,
  "go-karting": KartTrack,
  paintball: PaintballField,
};
