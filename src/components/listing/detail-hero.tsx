"use client";

import { useRouter } from "next/navigation";
import { useState, ViewTransition } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Cover } from "@/components/ui/cover";
import { coverTransitionName } from "@/lib/transitions";
import { SaveButton } from "./save-button";
import { ShareButton } from "./share-button";
import { PhotoViewer, scrollToSlide, useSlides } from "./photo-viewer";

/** Detail hero (wireframes 08 + 10): full-bleed cover with round white actions; the content sheet overlaps its bottom edge on phones. */
export function DetailHero({
  id,
  title,
  media,
  tone,
  icon,
  fallback,
  variant = 1,
  short,
  share,
}: {
  id: string;
  title: string;
  media: string[];
  tone: number;
  icon: string;
  fallback: string;
  variant?: number;
  /** Venue hero is shorter (230px) than the event hero (300px) on phones */
  short?: boolean;
  /** What the share button sends: details text and canonical link. Defaults to the title and current address. */
  share?: { text?: string; url?: string };
}) {
  const router = useRouter();
  const round = "grid size-11 place-items-center rounded-full border-0 bg-white text-ink shadow-[0_1px_2px_rgba(20,18,31,.08)] hover:bg-white";
  const frame = `${short ? "h-[230px]" : "h-[300px]"} w-full md:h-auto md:aspect-[16/8] md:rounded-[28px]`;
  // A callback ref (a state setter), not a ref object, so it is fine to pass in render.
  const { ref: stripRef, el: stripEl, index } = useSlides();
  const [viewer, setViewer] = useState<number | null>(null);
  const many = media.length > 1;
  const step = "absolute top-1/2 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-ink shadow transition-opacity hover:bg-white disabled:opacity-0 md:grid";
  return (
    <div className="relative">
      <ViewTransition name={coverTransitionName(id)} share="morph" default="none">
        {many ? (
          // Swipe through the photos in place; tap one to open it full screen.
          <div ref={stripRef} className={`no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain md:overflow-hidden ${frame}`} aria-label={`${media.length} photos`} role="group">
            {media.map((src, i) => (
              <button key={src} type="button" onClick={() => setViewer(i)} className="relative h-full w-full flex-none cursor-zoom-in snap-center" aria-label={`Open photo ${i + 1} of ${media.length}`}>
                <Cover media={[src]} tone={tone} icon={icon} alt={i === 0 ? title : ""} priority={i === 0} fit="contain" className="size-full" sizes="(max-width: 768px) 100vw, 800px" variant={variant} />
              </button>
            ))}
          </div>
        ) : (
          <button type="button" onClick={() => media[0] && setViewer(0)} disabled={!media[0]} className="block w-full cursor-zoom-in disabled:cursor-default" aria-label={media[0] ? "Open photo" : undefined} tabIndex={media[0] ? 0 : -1}>
            <Cover media={media} tone={tone} icon={icon} alt={title} priority fit="contain" className={frame} sizes="(max-width: 768px) 100vw, 800px" variant={variant} />
          </button>
        )}
      </ViewTransition>
      {many && (
        <>
          <button type="button" onClick={() => scrollToSlide(stripEl, index - 1)} disabled={index === 0} className={`${step} left-4`} aria-label="Previous photo">
            <ChevronLeft className="size-5" />
          </button>
          <button type="button" onClick={() => scrollToSlide(stripEl, index + 1)} disabled={index >= media.length - 1} className={`${step} right-4`} aria-label="Next photo">
            <ChevronRight className="size-5" />
          </button>
        </>
      )}
      <div className="absolute inset-x-4 top-4 flex justify-between md:hidden">
        <button type="button" onClick={() => (window.history.length > 1 ? router.back() : router.push(fallback))} className={round} aria-label="Go back">
          <ChevronLeft className="size-5" />
        </button>
        <div className="flex gap-2">
          <ShareButton title={title} text={share?.text} url={share?.url} className={round} />
          <SaveButton id={id} title={title} size="md" className={round} />
        </div>
      </div>
      {many && (
        <button type="button" onClick={() => setViewer(index)} className="absolute bottom-10 right-4 rounded-lg bg-black/40 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur md:bottom-4" aria-label={`Photo ${index + 1} of ${media.length}, open all photos`}>
          {index + 1} / {media.length}
        </button>
      )}
      {media[0] && <PhotoViewer media={media} title={title} open={viewer !== null} start={viewer ?? 0} onOpenChange={(o) => !o && setViewer(null)} />}
    </div>
  );
}
