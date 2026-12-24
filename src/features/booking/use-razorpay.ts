"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import type { Booking } from "@/contracts";
import { api, ApiError } from "@/lib/api/client";
import { urlId } from "@/lib/url-id";

interface CheckoutOrder {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  /** Opening the payment extends the hold; this is its new end. */
  holdExpiresAt: string | null;
  name: string;
  description: string;
  prefill: { contact?: string; name?: string };
}
type RazorpayResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCtor = new (o: Record<string, unknown>) => { open(): void; on(evt: string, cb: (r: { error?: { description?: string } }) => void): void };

/** When a booking's hold now ends, once its payment has been opened. */
export interface HoldEnd {
  bookingId: string;
  expiresAt: string | null;
}
/** The booking with its hold's end as last extended by opening the payment. */
export const withHold = <T extends { id: string; holdExpiresAt: string | null }>(b: T, h: HoldEnd | null | undefined): T => (h && h.bookingId === b.id && b.holdExpiresAt ? { ...b, holdExpiresAt: h.expiresAt } : b);

let scriptPromise: Promise<void> | null = null;
/** Razorpay Checkout is loaded only when someone pays. */
export function loadCheckout(src: string) {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/**
 * Open Razorpay Checkout for a held booking and settle the result: the server creates the order, the buyer pays in the
 * window, the server verifies and confirms, and a successful payment goes straight to the ticket. Closing the window
 * just stops (the hold stays); a failure leaves `error` set for the caller to show.
 */
export function useRazorpayCheckout(scriptSrc: string) {
  const router = useRouter();
  const qc = useQueryClient();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hold, setHold] = useState<HoldEnd | null>(null);

  const start = async (bookingId: string) => {
    setError(null);
    setOpening(true);
    try {
      const [order] = await Promise.all([api<CheckoutOrder>(`/api/bookings/${bookingId}/checkout`, { method: "POST" }), loadCheckout(scriptSrc)]);
      setHold({ bookingId, expiresAt: order.holdExpiresAt });
      const Razorpay = (window as unknown as { Razorpay: RazorpayCtor }).Razorpay;
      const rz = new Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: order.name,
        description: order.description,
        prefill: order.prefill,
        theme: { color: "#470937" },
        modal: { ondismiss: () => setOpening(false) },
        handler: async (r: RazorpayResult) => {
          try {
            const res = await api<{ outcome: "success" | "failed" | "refunded"; booking: Booking }>(`/api/bookings/${bookingId}/pay`, {
              body: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature },
            });
            void qc.invalidateQueries();
            if (res.outcome === "success") return router.replace(`/book/done/${urlId(bookingId)}`);
            setError(res.outcome === "refunded" ? "Your hold expired before the payment came through, so we've refunded it in full." : "Your bank declined the payment. Your spot is still held. Try again or use another method.");
          } catch (e) {
            setError(e instanceof ApiError ? e.message : "We couldn't confirm the payment. If money was taken, it will be confirmed or refunded automatically.");
          } finally {
            setOpening(false);
          }
        },
      });
      rz.on("payment.failed", (r) => {
        setError(r.error?.description ?? "The payment failed. Your spot is still held.");
        // Let them try again whether or not the sheet stays open.
        setOpening(false);
      });
      rz.open();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the payment");
      setOpening(false);
    }
  };

  return { start, opening, error, setError, hold };
}
