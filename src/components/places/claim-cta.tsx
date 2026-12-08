import Link from "next/link";
import { BadgeCheck, ChevronRight } from "lucide-react";

/**
 * "Own this business? Claim it — free" card for place and brand pages. Links to
 * `/claim/<brandSlug>?place=<placeId>` (sign-in happens there).
 *
 * Render it only for UNCLAIMED brands: this component doesn't check, so the caller must skip it when
 * `brand.claimed` is true.
 */
export function ClaimCta({ brandSlug, placeId }: { brandSlug: string; placeId?: string | null }) {
  const href = `/claim/${encodeURIComponent(brandSlug)}${placeId ? `?place=${encodeURIComponent(placeId)}` : ""}`;
  return (
    <Link
      href={href}
      prefetch={false}
      rel="nofollow"
      className="group flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-brand"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-tint text-brand" aria-hidden>
        <BadgeCheck className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-sm">Own this business?</b>
        <span className="text-[13px] text-muted">Claim it — free. Fix your details, add photos and list events.</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}
