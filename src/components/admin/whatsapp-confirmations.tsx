"use client";

import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminAction } from "./use-admin-action";

/** On an event that takes bookings here: whether guests also get their confirmation and ticket QR on WhatsApp. */
export function WhatsappConfirmations({ listingId, on }: { listingId: string; on: boolean }) {
  const act = useAdminAction<boolean>((v) => ({ url: `/api/admin/listings/${listingId}/whatsapp`, body: { on: v } }), {
    success: (v) => (v ? "WhatsApp confirmations are on for this event" : "WhatsApp confirmations are off for this event"),
  });
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <MessageCircle className="size-4 text-brand" /> WhatsApp confirmation: {on ? "on" : "off"}
        </p>
        <p className="text-sm text-muted">Guests get their booking details and ticket QR on WhatsApp when a booking is confirmed. Meta may charge tonite for each message.</p>
      </div>
      <Button size="sm" variant={on ? "secondary" : "soft"} loading={act.isPending} onClick={() => act.mutate(!on)}>
        {on ? "Turn off" : "Turn on"}
      </Button>
    </div>
  );
}
