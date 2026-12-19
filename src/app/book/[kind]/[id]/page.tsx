import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getListingDetailById, getVenueDetailById } from "@/services/discover";
import { isFestival } from "@/services/festival";
import { loadInventory } from "@/services/inventory";
import { or404 } from "@/lib/or404";
import { readUnlock } from "@/lib/private-unlock";
import { ServiceError } from "@/services/errors";
import { Journey } from "@/features/booking/journey";
import type { JourneyTarget } from "@/features/booking/types";
import { realId } from "@/lib/url-id-server";
import { comingSoon, eventOnSale } from "@/lib/site-mode";

export const metadata: Metadata = { title: "Book" };

async function loadTarget(kind: string, id: string, token: string | null): Promise<JourneyTarget> {
  if (kind === "e") {
    // A password-protected private event goes back to its link page, which asks for the password.
    const unlock = token ? await readUnlock(id) : null;
    const detail = await or404(
      getListingDetailById(id, { token, unlock }).catch((e) => {
        if (token && e instanceof ServiceError && e.code === "password_required") redirect(`/x/${encodeURIComponent(token)}`);
        throw e;
      }),
    );
    if (detail.template.bookingMode === "none") notFound();
    // Before launch only the events in SITE_OPEN_EVENTS are on sale.
    if (!eventOnSale(detail.listing.slug)) redirect("/");
    // A multi-day event's picker shows every day, ended ones too (the detail only carries upcoming days).
    if (isFestival(detail.listing)) return { kind: "e", detail, festivalSessions: (await loadInventory([detail.listing])).get(detail.listing.id)?.sessions };
    return { kind: "e", detail };
  }
  if (kind === "v") {
    if (comingSoon()) redirect("/");
    const detail = await or404(getVenueDetailById(id));
    // Courts are booked on another site for now: an old link or a typed address goes there, never to the slot picker.
    if (detail.bookingUrl) redirect(detail.bookingUrl);
    return { kind: "v", detail };
  }
  notFound();
}

export default async function BookPage({ params, searchParams }: { params: Promise<{ kind: string; id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { kind, id: fromUrl } = await params;
  const id = await realId(fromUrl, kind === "v" ? ["venues"] : ["listings"]);
  const { t } = await searchParams;
  const target = await loadTarget(kind, id, t ?? null);
  return (
    <Suspense>
      <Journey target={target} />
    </Suspense>
  );
}
