"use client";

import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/**
 * Shares a page. On phones (touch) it opens the native share sheet with `text` and the link; elsewhere,
 * or when the sheet isn't available, it copies `text` followed by the link to the clipboard.
 * `url` defaults to the current address; pass the canonical URL so tracking/query params aren't shared.
 */
export function ShareButton({ title, text, url, className }: { title: string; text?: string; url?: string; className?: string }) {
  return (
    <button
      type="button"
      aria-label="Share"
      className={cn("grid size-11 place-items-center rounded-full border border-line bg-surface/90 text-ink backdrop-blur hover:bg-surface", className)}
      onClick={async () => {
        const link = url ?? window.location.href;
        const touch = window.matchMedia?.("(pointer: coarse)").matches;
        if (touch && navigator.share) {
          try {
            await navigator.share({ title, text, url: link });
            return;
          } catch (e) {
            // Closing the sheet is not a failure; anything else falls through to copying.
            if (e instanceof DOMException && e.name === "AbortError") return;
          }
        }
        const body = text ? `${text}\n${link}` : link;
        try {
          await navigator.clipboard.writeText(body);
          toast.success(text ? "Details and link copied" : "Link copied");
        } catch {
          toast.error("Couldn't copy. Copy the address from your browser's address bar instead.");
        }
      }}
    >
      <Share2 className="size-[20px]" />
    </button>
  );
}
