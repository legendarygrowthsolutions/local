"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Sticky jump links for the feature sections; the one you're reading is highlighted. */
export function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        setActive(items.find((i) => seen.get(i.id))?.id ?? null);
      },
      { rootMargin: "-35% 0px -55% 0px" },
    );
    for (const i of items) {
      const el = document.getElementById(i.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [items]);

  // Keep the active chip visible in the horizontal strip on phones.
  useEffect(() => {
    if (!active || !nav.current) return;
    const chip = nav.current.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (!chip) return;
    const n = nav.current;
    n.scrollTo({ left: chip.offsetLeft - (n.clientWidth - chip.clientWidth) / 2, behavior: "smooth" });
  }, [active]);

  return (
    <div className="sticky top-0 z-30 -my-8 bg-ground/85 py-3 backdrop-blur-md md:top-[74px] md:-my-14">
      <nav ref={nav} aria-label="Features" className="no-scrollbar flex gap-2 overflow-x-auto scroll-smooth px-5 md:justify-center md:px-0">
        {items.map((p) => {
          const on = active === p.id;
          return (
            <a
              key={p.id}
              data-id={p.id}
              href={`#${p.id}`}
              aria-current={on ? "true" : undefined}
              className={cn(
                "flex-none rounded-full border px-4 py-2 text-sm font-semibold transition-[background-color,color,border-color,transform] duration-300 active:scale-95",
                on ? "border-ink bg-ink text-surface" : "border-line bg-surface hover:-translate-y-0.5 hover:border-brand/40 hover:text-brand",
              )}
            >
              {p.label}
            </a>
          );
        })}
      </nav>
    </div>
  );
}
