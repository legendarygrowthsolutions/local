"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import type { OpsBookingView, OpsFindGuestResult } from "@/contracts/festival";
import { describeOpsError, opsFetch } from "./api";
import { guestRefusal } from "./boxoffice";
import { useOps } from "./context";

/**
 * Find the guest a screen works for (card issue, counter sale) from a ticket read, a typed booking ID or a mobile number,
 * with the box office's search (`guests/find`, read as lib/ops/lookup.ts reads it). One guest: `onGuest`. Several for
 * one number: `choices`, shown with `GuestPicker`; `pick` takes one. Nobody for a number: `onNoBooking(phone)`, to carry
 * on as a walk-in with that number. A booking that isn't confirmed is refused with the reason. `clear` drops the list
 * when the screen starts over, so the next customer never sees the last one's.
 */
export function useFindGuest({ onGuest, onNoBooking }: { onGuest: (g: OpsBookingView) => void; onNoBooking: (phone: string) => void }) {
  const { path } = useOps();
  const [choices, setChoices] = useState<OpsFindGuestResult | null>(null);
  const pick = (g: OpsBookingView) => {
    const why = guestRefusal(g.status);
    if (why) return void toast.error(why);
    setChoices(null);
    onGuest(g);
  };
  const find = useMutation({
    mutationFn: (query: string) => opsFetch<OpsFindGuestResult>(path("guests", "find"), { body: { query } }),
    onSuccess: (r) => {
      if (r.guests.length > 1) return setChoices(r);
      setChoices(null);
      if (r.guests.length === 1) return pick(r.guests[0]);
      if (r.by === "phone" && r.phone) return onNoBooking(r.phone);
      toast.error("No booking with that ID for this event");
    },
    onError: (e) => {
      setChoices(null);
      toast.error(describeOpsError(e));
    },
  });
  /** Drop the list: the screen started over, or went on without picking (a walk-in). */
  const clear = () => setChoices(null);
  return { find: find.mutate, pending: find.isPending, choices, pick, clear };
}
