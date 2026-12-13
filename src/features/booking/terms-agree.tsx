"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ListingTerms } from "@/contracts";
import { RichText } from "@/components/ui/rich-text";
import { cn } from "@/lib/utils";

/**
 * The event's terms & conditions at checkout. With `requireAccept` the guest must tick the box
 * before the hold is made (the server checks it again); otherwise the terms are only shown.
 */
export function TermsAgree({ terms, accepted, onChange, showError }: { terms: ListingTerms; accepted: boolean; onChange: (v: boolean) => void; showError: boolean }) {
  const [open, setOpen] = useState(false);
  const error = showError && terms.requireAccept && !accepted;
  return (
    <section className={cn("mt-6 rounded-2xl border bg-surface", error ? "border-danger" : "border-line")} aria-labelledby="terms-title">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="terms-body" className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
        <span id="terms-title" className="text-[15px] font-semibold">
          Event terms & conditions
        </span>
        <span className="flex items-center gap-1 text-sm font-semibold text-brand">
          {open ? "Hide" : "Read"}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
        </span>
      </button>
      {open && (
        <div id="terms-body" className="max-h-[50dvh] overflow-y-auto border-t border-line px-4 py-3.5">
          <RichText doc={terms.doc} className="text-sm" />
        </div>
      )}
      {terms.requireAccept && (
        <label className="flex items-start gap-3 border-t border-line px-4 py-3.5 text-[15px]">
          <input
            id="terms-agree"
            type="checkbox"
            className="mt-0.5 size-[20px] shrink-0 accent-[var(--color-brand)]"
            checked={accepted}
            onChange={(e) => onChange(e.target.checked)}
            aria-invalid={error || undefined}
            aria-describedby={error ? "terms-error" : undefined}
          />
          <span>
            I have read and agree to the organiser&apos;s terms & conditions for this event.
            {error && (
              <span id="terms-error" role="alert" className="mt-1 block text-sm font-semibold text-danger">
                Please agree to the terms to continue.
              </span>
            )}
          </span>
        </label>
      )}
    </section>
  );
}
