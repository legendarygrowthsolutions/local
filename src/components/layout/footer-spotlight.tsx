"use client";

import { useEffect, useRef } from "react";

/** Half-width of the pool of light on the "floor", and how squashed it is (seen at an angle). */
const POOL = 150;
const SQUASH = 0.34;

/**
 * A stage follow-spot on the footer: a lamp fixed at the top centre throws a cone of light that swings
 * to wherever the cursor is and lands as an oval pool there. It trails the cursor slightly, the way a
 * hand-operated spot does. Shown only while the pointer is over the footer, and skipped for touch
 * screens and for people who ask for reduced motion.
 */
export function FooterSpotlight() {
  const svg = useRef<SVGSVGElement>(null);
  const cone = useRef<SVGPolygonElement>(null);
  const pool = useRef<SVGEllipseElement>(null);
  const fade = useRef<SVGLinearGradientElement>(null);

  useEffect(() => {
    const root = svg.current;
    const host = root?.parentElement;
    if (!root || !host || !cone.current || !pool.current || !fade.current) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    let on = false;
    // Where the light is, and where the cursor wants it.
    const at = { x: 0, y: 0 };
    const to = { x: 0, y: 0 };

    const draw = () => {
      const lamp = host.clientWidth / 2;
      cone.current!.setAttribute("points", `${lamp - 5},-4 ${lamp + 5},-4 ${at.x + POOL},${at.y} ${at.x - POOL},${at.y}`);
      pool.current!.setAttribute("cx", String(at.x));
      pool.current!.setAttribute("cy", String(at.y));
      const g = fade.current!;
      g.setAttribute("x1", String(lamp));
      g.setAttribute("x2", String(at.x));
      g.setAttribute("y2", String(at.y));
    };
    const step = () => {
      at.x += (to.x - at.x) * 0.14;
      at.y += (to.y - at.y) * 0.14;
      draw();
      frame = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) > 0.3 ? requestAnimationFrame(step) : 0;
    };
    const move = (e: PointerEvent) => {
      const box = host.getBoundingClientRect();
      to.x = e.clientX - box.left;
      to.y = e.clientY - box.top;
      if (!on) {
        // Switch on already pointing at the cursor instead of sweeping in from a corner.
        on = true;
        at.x = to.x;
        at.y = to.y;
        root.style.opacity = "1";
      }
      if (!frame) frame = requestAnimationFrame(step);
    };
    const leave = () => {
      on = false;
      root.style.opacity = "0";
    };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <svg ref={svg} aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-0 transition-opacity duration-500 ease-[var(--ease-out-soft)]">
      <defs>
        <linearGradient ref={fade} id="footer-spot-cone" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff0d9" stopOpacity="0.34" />
          <stop offset="1" stopColor="#fff0d9" stopOpacity="0.05" />
        </linearGradient>
        <radialGradient id="footer-spot-pool">
          <stop offset="0" stopColor="#fff0d9" stopOpacity="0.3" />
          <stop offset="0.7" stopColor="#ff6b00" stopOpacity="0.1" />
          <stop offset="1" stopColor="#ff6b00" stopOpacity="0" />
        </radialGradient>
      </defs>
      <polygon ref={cone} fill="url(#footer-spot-cone)" style={{ filter: "blur(5px)" }} />
      <ellipse ref={pool} rx={POOL} ry={POOL * SQUASH} fill="url(#footer-spot-pool)" />
    </svg>
  );
}
