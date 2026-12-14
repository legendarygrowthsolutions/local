import { cn } from "@/lib/utils";

/**
 * Quiet decoration behind /join: a warm glow, a faint dot grid that fades out, and a few line doodles
 * (sparkles, a ticket, a squiggle, rings) in the margins. Colours come from theme tokens, so it reads
 * in classic and v2, light and dark. Purely decorative: hidden from assistive tech, never clickable.
 */
export function JoinBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {/* Glow behind the hero. */}
      <div className="absolute left-1/2 top-[-120px] h-[420px] w-[760px] max-w-[140vw] -translate-x-1/2 rounded-full bg-spark opacity-[0.10] blur-[110px]" />
      {/* Dot grid, strongest near the top and fading out. */}
      <div
        className="absolute inset-x-0 top-0 h-[900px] opacity-[0.10]"
        style={{
          backgroundImage: "radial-gradient(var(--color-ink) 1px, transparent 1.2px)",
          backgroundSize: "24px 24px",
          maskImage: "radial-gradient(ellipse 70% 60% at 50% 20%, #000 20%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 20%, #000 20%, transparent 75%)",
        }}
      />

      {/* Doodles in the side margins (wide screens). */}
      <Sparkle className="absolute left-[calc(50%-420px)] top-[110px] hidden size-9 rotate-12 text-spark opacity-60 md:block" />
      <Sparkle className="absolute left-[calc(50%-370px)] top-[175px] hidden size-4 text-spark opacity-40 md:block" />
      <Ticket className="absolute left-[calc(50%+360px)] top-[150px] hidden w-[92px] rotate-[14deg] text-ink opacity-[0.16] md:block" />
      <Squiggle className="absolute left-[calc(50%-470px)] top-[430px] hidden w-[120px] -rotate-6 text-spark opacity-35 md:block" />
      <Ring className="absolute left-[calc(50%+390px)] top-[470px] hidden size-[70px] text-ink opacity-[0.14] md:block" />
      <Sparkle className="absolute left-[calc(50%+420px)] top-[620px] hidden size-6 -rotate-12 text-spark opacity-45 md:block" />
      <Plus className="absolute left-[calc(50%-400px)] top-[700px] hidden size-5 text-ink opacity-20 md:block" />
      <Ring className="absolute left-[calc(50%-440px)] top-[860px] hidden size-[44px] text-spark opacity-30 md:block" />

      {/* Two small ones near the edges on phones. */}
      <Sparkle className="absolute right-3 top-[18px] size-5 text-spark opacity-50 md:hidden" />
      <Squiggle className="absolute -left-6 top-[560px] w-[90px] rotate-12 text-spark opacity-25 md:hidden" />
    </div>
  );
}

/** Four-point sparkle, filled. */
export function Sparkle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 0c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12C6.2 11.4 11.4 6.2 12 0Z" />
    </svg>
  );
}

function Ticket({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 56" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" aria-hidden>
      <path d="M6 4h84a2 2 0 0 1 2 2v13a9 9 0 0 0 0 18v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V37a9 9 0 0 0 0-18V6a2 2 0 0 1 2-2Z" />
      <path d="M66 8v40" strokeDasharray="4 5" strokeLinecap="round" />
      <path d="M18 20h32M18 28h24M18 36h16" strokeLinecap="round" />
    </svg>
  );
}

function Squiggle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 24" className={className} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden>
      <path d="M3 12c9-12 18-12 27 0s18 12 27 0 18-12 27 0 18 12 27 0" />
    </svg>
  );
}

function Ring({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
      <circle cx="32" cy="32" r="29" strokeDasharray="6 7" strokeLinecap="round" />
    </svg>
  );
}

function Plus({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn(className)} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
      <path d="M10 2v16M2 10h16" />
    </svg>
  );
}
