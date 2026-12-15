"use client";

import { useState } from "react";
import type { VenueDetail } from "@/contracts";
import { formatINR } from "@/lib/pricing";
import { perPlayer } from "@/lib/sports/themes";
import { SPORTS_BOOKING_PARTNER } from "@/lib/sports-booking";
import { cn } from "@/lib/utils";
import { StickyCta } from "./sticky-cta";
import { urlId } from "@/lib/url-id";

/** Wireframe 10: sport picker → that sport's courts → sticky "Book a slot" deep-linked to the sport. */
export function VenueSports({ detail }: { detail: Pick<VenueDetail, "venue" | "resources" | "sportSummaries" | "bookingUrl"> }) {
  const { venue, resources, sportSummaries, bookingUrl } = detail;
  const [sport, setSport] = useState(sportSummaries[0]?.slug);
  const current = sportSummaries.find((s) => s.slug === sport) ?? sportSummaries[0];
  const courts = resources.filter((r) => r.sport === current?.slug);
  const href = bookingUrl ?? `/book/v/${urlId(venue.id)}${current ? `?sport=${current.slug}` : ""}`;
  const split = perPlayer(current?.slug, current?.priceFrom ?? 0);
  return (
    <>
      {sportSummaries.length > 1 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg font-semibold md:text-xl">Pick a sport</h2>
          <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:px-0" role="radiogroup" aria-label="Sport">
            {sportSummaries.map((s) => {
              const on = s.slug === current?.slug;
              return (
                <button
                  key={s.slug}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setSport(s.slug)}
                  className={cn("flex min-w-28 flex-none flex-col items-start gap-0.5 rounded-2xl border-[1.5px] px-3.5 py-3 text-left transition-colors", on ? "border-brand bg-tint" : "border-line-strong bg-surface hover:border-ink/30")}
                >
                  <b className="text-sm">{s.name}</b>
                  <small className={cn("text-xs", on ? "text-brand-ink" : "text-muted")}>
                    {s.courts} {s.courts === 1 ? "court" : "courts"} · {formatINR(s.priceFrom)}/hr
                  </small>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="flex flex-col">
        <h2 className="mb-1 text-lg font-semibold md:text-xl">{current?.name} courts</h2>
        <ul>
          {courts.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 border-b border-line py-3 text-sm last:border-0">
              <span>
                <b>{r.name}</b>
                <span className="text-muted">
                  {" "}
                  · {r.indoor ? "Indoor" : "Outdoor"} · {r.surface}
                </span>
              </span>
              <span className="flex-none text-[13px] text-muted">{r.slotLengthMins} min slots</span>
            </li>
          ))}
        </ul>
        {split && current && (
          <p className="mt-2 flex items-baseline gap-2 rounded-2xl bg-tint px-4 py-3 text-sm">
            <b className="text-lg text-brand-ink">{formatINR(split.each)} each</b>
            <span className="text-muted">
              for {split.label}: {formatINR(current.priceFrom)}/hr split {split.players} ways
            </span>
          </p>
        )}
      </section>

      <StickyCta
        title={`${current?.name ?? "Courts"} from`}
        price={
          <>
            {formatINR(current?.priceFrom ?? 0)}
            <span className="font-sans text-sm font-medium text-muted">/hr</span>
          </>
        }
        note={split ? `${formatINR(split.each)} each for ${split.label}` : undefined}
        href={href}
        label={bookingUrl ? `Book on ${SPORTS_BOOKING_PARTNER}` : "Book a slot"}
        external={!!bookingUrl}
      />
    </>
  );
}
