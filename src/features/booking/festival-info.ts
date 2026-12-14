"use client";

import { useQuery } from "@tanstack/react-query";
import type { EntryMode, PublicWalletInfo } from "@/contracts";
import { api } from "@/lib/api/client";

export type FestivalGuestInfo = PublicWalletInfo & { entryMode: EntryMode; href: string | null };

/**
 * How a multi-day event lets people in and where its wallet page is (`GET /api/public/wallet/[listingId]`),
 * for a festival booking's ticket. Null until loaded, for other bookings, and for events without a public page.
 */
export function useFestivalGuestInfo(listingId: string | null | undefined): FestivalGuestInfo | null {
  const q = useQuery({
    queryKey: ["festival-guest-info", listingId],
    queryFn: () => api<FestivalGuestInfo>(`/api/public/wallet/${listingId}`),
    enabled: !!listingId,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data ?? null;
}

/** What to do with the booking QR, by how the event lets people in. */
export const entryHowTo = (mode: EntryMode | null | undefined) =>
  mode === "card" || mode === "both" ? "Show this QR at the Box Office to collect your tap card with your entry and credits on it." : "Show this QR at the gate on each day you're going.";
