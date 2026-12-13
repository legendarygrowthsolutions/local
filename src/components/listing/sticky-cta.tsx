import Link from "next/link";
import { cn } from "@/lib/utils";

/** Mobile sticky bottom bar on detail pages (wireframes 08 + 10): "Starts from" over a big price, CTA on the right. */
export function StickyCta({ title, price, note, href, label, disabled, external }: { title: string; price: React.ReactNode; note?: string; href: string; label: string; disabled?: boolean; external?: boolean }) {
  return (
    <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface md:hidden">
      <div className="flex min-h-[92px] items-center justify-between gap-4 px-5 pb-2">
        <div className="min-w-0">
          <p className="truncate text-xs text-muted">{title}</p>
          <p className="truncate text-2xl font-semibold leading-tight">{price}</p>
          {note && <p className="truncate text-xs font-semibold text-free">{note}</p>}
        </div>
        <Link
          href={href}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
          aria-disabled={disabled}
          className={cn(
            "inline-flex h-[56px] flex-none items-center justify-center rounded-2xl bg-action px-7 text-base font-semibold text-on-action transition-colors hover:bg-action-hover",
            disabled && "pointer-events-none bg-line-strong text-muted",
          )}
        >
          {label}
        </Link>
      </div>
    </div>
  );
}
