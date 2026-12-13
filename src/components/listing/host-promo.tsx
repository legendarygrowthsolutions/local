import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LogoMark } from "@/components/ui/logo";
import { SITE_NAME } from "@/lib/utils";

/** The invitation to host, between rails on the home page: a plum panel lit by the brand's spotlight. */
export function HostPromo() {
  return (
    <section className="px-5 md:px-0">
      <div className="group relative overflow-hidden rounded-[28px] bg-feature p-6 text-cream md:px-12 md:py-11">
        {/* The spotlight from the logo, standing at the right edge and throwing its beam across the panel. */}
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-[58%] max-md:w-full">
          <span className="absolute -top-10 right-[14%] h-[150%] w-[70%] bg-cream opacity-[0.06] [clip-path:polygon(88%_0,100%_0,62%_100%,0_100%)] max-md:hidden" />
          {/* Two copies of the mark, one cut to the beam and one to the dot, so the dot can lift when the panel is hovered. */}
          <LogoMark className="absolute -bottom-10 right-8 h-44 text-tangerine max-md:-bottom-8 max-md:right-5 max-md:h-28 md:right-[12%] md:h-[280px] [clip-path:inset(24%_0_0_0)]" />
          <LogoMark className="absolute -bottom-10 right-8 h-44 text-tangerine max-md:-bottom-8 max-md:right-5 max-md:h-28 md:right-[12%] md:h-[280px] transition-transform duration-500 ease-[var(--ease-out-soft)] [clip-path:inset(0_0_76%_0)] group-hover:-translate-y-3 motion-reduce:transition-none" />
        </span>
        <div className="relative max-w-[30rem] max-md:pr-16">
          <p className="text-[13px] font-medium text-tangerine">For organisers and venues</p>
          <h2 className="mt-1.5 font-display text-[28px] leading-[1.08] md:text-[40px]">Run something people love?</h2>
          <p className="mt-2.5 text-sm text-feature-muted md:text-base">List events for free, sell tickets and fill your courts. Get approved in a day.</p>
          <Link href="/host/apply" className="mt-6 inline-flex h-12 w-fit items-center gap-2 rounded-xl bg-tangerine px-5 font-semibold text-plum transition-colors hover:bg-action-hover">
            Host on {SITE_NAME} <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}
