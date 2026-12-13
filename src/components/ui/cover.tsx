import Image from "next/image";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./icon";

const TONES = ["bg-tone-0", "bg-tone-1", "bg-tone-2", "bg-tone-3"];

/**
 * Listing artwork. Real photos when available; otherwise calm tone-on-tone
 * shapes picked by listing id (PLAN §7 "fallback art").
 */
export function Cover({
  media,
  tone,
  icon,
  alt,
  className,
  priority,
  sizes = "(max-width: 768px) 80vw, 320px",
  variant = 0,
  fit = "cover",
}: {
  media: string[];
  tone: number;
  icon: string;
  alt: string;
  className?: string;
  /** Above-the-fold image (hero, first cards): load eagerly at high priority instead of lazily. */
  priority?: boolean;
  sizes?: string;
  variant?: number;
  /**
   * "cover" fills and crops. "contain" shows the whole image over a blurred copy of itself, for frames whose shape
   * doesn't match the artwork (a portrait event poster in a wide hero), so poster text is never cut off.
   */
  fit?: "cover" | "contain";
}) {
  if (media[0]) {
    const load = priority ? ({ loading: "eager", fetchPriority: "high" } as const) : ({ loading: "lazy" } as const);
    return (
      // The tone fills the frame while the image loads, so there is no white flash.
      <div className={cn("relative overflow-hidden", TONES[tone % 4], className)}>
        {fit === "contain" && (
          // A tiny rendition, blurred: costs a few KB and fills the bars around the poster.
          <Image src={media[0]} alt="" aria-hidden fill sizes="48px" {...load} className="scale-125 object-cover opacity-80 blur-2xl" />
        )}
        <Image src={media[0]} alt={alt} fill sizes={sizes} {...load} className={fit === "contain" ? "object-contain" : "object-cover"} />
      </div>
    );
  }
  // Shapes are ink at low opacity: a slightly deeper tone on light, a slightly lighter one on plum.
  const ink = "var(--color-ink)";
  const v = (tone + variant) % 3;
  return (
    <div className={cn("relative overflow-hidden", TONES[tone % 4], className)} {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}>
      <svg className="absolute inset-0 size-full opacity-[0.22]" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {v === 0 && (
          <>
            <circle cx="320" cy="60" r="120" fill={ink} opacity="0.55" />
            <circle cx="70" cy="290" r="90" fill={ink} opacity="0.35" />
          </>
        )}
        {v === 1 && (
          <>
            <rect x="-40" y="170" width="300" height="300" rx="150" fill={ink} opacity="0.45" />
            <rect x="250" y="-60" width="200" height="200" rx="40" transform="rotate(18 350 40)" fill={ink} opacity="0.4" />
          </>
        )}
        {v === 2 && (
          <>
            <path d="M0 220 C 100 160, 180 280, 400 190 L 400 300 L 0 300 Z" fill={ink} opacity="0.5" />
            <circle cx="300" cy="90" r="56" fill={ink} opacity="0.45" />
          </>
        )}
      </svg>
      <CategoryIcon name={icon} className="absolute bottom-[14%] left-[8%] size-[22%] max-h-16 max-w-16 text-ink/25" strokeWidth={1.8} />
    </div>
  );
}
