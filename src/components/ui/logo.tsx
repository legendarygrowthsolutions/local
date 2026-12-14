import Link from "next/link";
import { cn, SITE_NAME } from "@/lib/utils";

// Brand art lives in public/brand (built from the tonite playbook). It is painted as a CSS mask filled with
// the current text colour, so one cached file follows the light and dark themes.
// Category wordmarks are for category campaigns only; navigation always uses the primary spotlight wordmark.
const ART = {
  primary: { src: "/brand/tonite-wordmark-plum.svg", ratio: 1196 / 356 },
  // The primary wordmark minus its i, for <Logo>: the i is drawn on its own layer so it can light up cleanly.
  "primary-no-i": { src: "/brand/tonite-wordmark-no-i-plum.svg", ratio: 1196 / 356 },
  sports: { src: "/brand/tonite-sports-plum.svg", ratio: 1228.4 / 345.3 },
  supper: { src: "/brand/tonite-supper-plum.svg", ratio: 1219.9 / 345.3 },
  "open-mic": { src: "/brand/tonite-open-mic-plum.svg", ratio: 1225.7 / 350.7 },
  spotlight: { src: "/brand/tonite-spotlight-plum.svg", ratio: 88.4 / 347.8 },
} as const;
export type LogoVariant = Exclude<keyof typeof ART, "spotlight" | "primary-no-i">;

function Art({ name, className, label }: { name: keyof typeof ART; className?: string; label?: string }) {
  const { src, ratio } = ART[name];
  const mask = `url(${src}) center / contain no-repeat`;
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={cn("inline-block shrink-0 bg-current", className)}
      style={{ aspectRatio: ratio, mask, WebkitMask: mask }}
    />
  );
}

/** The tonite wordmark. Height sets the size; keep it at 34px or more (112px wide, the playbook minimum) and use <LogoMark> below that. */
export function Wordmark({ variant = "primary", className, label = SITE_NAME }: { variant?: LogoVariant; className?: string; label?: string }) {
  return <Art name={variant} className={cn("h-[34px]", className)} label={label} />;
}

/** The spotlight "i" on its own, for tight spaces. */
export function LogoMark({ className, label }: { className?: string; label?: string }) {
  return <Art name="spotlight" className={cn("h-7", className)} label={label} />;
}

/** `h-*` classes in `className` size the mark (default 34px tall). On hover the lamp in the i switches on.
 *  The primary wordmark is drawn without its i plus the i as its own layer, so the lit i has no plum edge showing round it. */
export function Logo({ href = "/", className, onDark, variant = "primary" }: { href?: string; className?: string; onDark?: boolean; variant?: LogoVariant }) {
  const lamp = `url(${ART.spotlight.src}) center / contain no-repeat`;
  return (
    <Link href={href} className={cn("inline-flex h-[34px] shrink-0 items-center", onDark ? "logo-on-dark text-logo" : "text-logo", className)} aria-label={`${SITE_NAME} home`}>
      <span className="logo-wrap relative inline-flex h-full">
        {variant === "primary" ? <Art name="primary-no-i" className="h-full" /> : <Wordmark variant={variant} label="" className="h-full" />}
        {variant === "primary" && <span aria-hidden className="logo-lamp" style={{ mask: lamp, WebkitMask: lamp }} />}
      </span>
    </Link>
  );
}

/** Loading mark: the spotlight with a slowly breathing lamp. Use where a page or panel is loading. */
export function LogoLoader({ className, label = "Loading" }: { className?: string; label?: string }) {
  return (
    <span role="status" aria-label={label} className={cn("inline-flex text-brand", className)}>
      <Art name="spotlight" className="lamp-loader h-10" />
    </span>
  );
}
