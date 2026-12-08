"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A horizontal scroll-snap strip: returns a callback ref for it, the element, and the index of the slide in view.
 * A callback ref (not useRef) so the listener attaches whenever the strip mounts, including inside a portal.
 */
export function useSlides() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!el) return;
    const onScroll = () => setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [el]);
  return { ref: setEl, el, index };
}

export function scrollToSlide(el: HTMLDivElement | null, i: number, smooth = true) {
  if (!el) return;
  el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? "smooth" : "instant" });
}

/** Full-screen photo viewer: swipe or arrow keys between photos, Escape or ✕ to close. */
export function PhotoViewer({ media, title, open, start, onOpenChange }: { media: string[]; title: string; open: boolean; start: number; onOpenChange: (o: boolean) => void }) {
  const { ref, el, index } = useSlides();
  const go = (i: number) => scrollToSlide(el, Math.max(0, Math.min(media.length - 1, i)));

  // Open on the photo that was tapped, once the strip has mounted and laid out.
  useEffect(() => {
    if (!open || !el) return;
    const id = requestAnimationFrame(() => scrollToSlide(el, start, false));
    return () => cancelAnimationFrame(id);
  }, [open, start, el]);

  const arrow = "absolute top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition-colors hover:bg-white/25 disabled:opacity-0 md:grid";
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/95" />
        <Dialog.Content
          className="fixed inset-0 z-50 flex flex-col bg-black outline-none"
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") go(index + 1);
            if (e.key === "ArrowLeft") go(index - 1);
          }}
        >
          <Dialog.Title className="sr-only">Photos of {title}</Dialog.Title>
          <Dialog.Description className="sr-only">Swipe or use the arrow keys to see more photos.</Dialog.Description>
          <div className="flex items-center justify-between px-4 pt-4 text-white">
            <span className="text-sm font-semibold" aria-live="polite">
              {index + 1} / {media.length}
            </span>
            <Dialog.Close className="grid size-11 place-items-center rounded-full bg-white/15 backdrop-blur hover:bg-white/25" aria-label="Close photos">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <div className="relative min-h-0 flex-1">
            <div ref={ref} className="no-scrollbar flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
              {media.map((src, i) => (
                <div key={src} className="relative h-full w-full flex-none snap-center">
                  <Image src={src} alt={`${title}, photo ${i + 1} of ${media.length}`} fill sizes="100vw" className="object-contain" loading={Math.abs(i - start) <= 1 ? "eager" : "lazy"} />
                </div>
              ))}
            </div>
            <button type="button" onClick={() => go(index - 1)} disabled={index === 0} className={cn(arrow, "left-4")} aria-label="Previous photo">
              <ChevronLeft className="size-6" />
            </button>
            <button type="button" onClick={() => go(index + 1)} disabled={index >= media.length - 1} className={cn(arrow, "right-4")} aria-label="Next photo">
              <ChevronRight className="size-6" />
            </button>
          </div>
          <div className="no-scrollbar flex justify-center gap-2 overflow-x-auto px-4 py-4">
            {media.map((src, i) => (
              <button
                key={src}
                type="button"
                onClick={() => go(i)}
                aria-label={`Photo ${i + 1}`}
                aria-current={i === index}
                className={cn("relative h-12 w-16 flex-none overflow-hidden rounded-lg border-2 transition-opacity", i === index ? "border-white" : "border-transparent opacity-50 hover:opacity-80")}
              >
                <Image src={src} alt="" fill sizes="64px" className="object-cover" />
              </button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
