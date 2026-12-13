import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getListingDetailById, getVenueDetailById } from "@/services/discover";
import { isFestival } from "@/services/festival";
import { loadInventory } from "@/services/inventory";
import { or404 } from "@/lib/or404";
import { Journey } from "@/features/booking/journey";
import type { JourneyTarget } from "@/features/booking/types";

export const metadata: Metadata = { title: "Book" };

async function loadTarget(kind: string, id: string, token: string | null): Promise<JourneyTarget> {
  if (kind === "e") {
    const detail = await or404(getListingDetailById(id, { token }));
    if (detail.template.bookingMode === "none") notFound();
    // A multi-day event's picker shows every day, ended ones too (the detail only carries upcoming days).
    if (isFestival(detail.listing)) return { kind: "e", detail, festivalSessions: (await loadInventory([detail.listing])).get(detail.listing.id)?.sessions };
    return { kind: "e", detail };
  }
  if (kind === "v") {
    const detail = await or404(getVenueDetailById(id));
    // Courts are booked on another site for now: an old link or a typed address goes there, never to the slot picker.
    if (detail.bookingUrl) redirect(detail.bookingUrl);
    return { kind: "v", detail };
  }
  notFound();
}

export default async function BookPage({ params, searchParams }: { params: Promise<{ kind: string; id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { kind, id } = await params;
  const { t } = await searchParams;
  const target = await loadTarget(kind, id, t ?? null);
  return (
    <Suspense>
      <Journey target={target} />
    </Suspense>
  );
}
