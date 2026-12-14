import type { Metadata } from "next";
import { PolicyDoc } from "@/components/legal/policy-doc";
import type { PolicySection } from "@/lib/legal";
import { COMPANY as C, SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Ticket delivery policy",
  description: `How tickets and bookings made on ${SITE_NAME} are delivered. Nothing is shipped: tickets are digital and arrive instantly.`,
  alternates: { canonical: "/legal/delivery" },
};

const MAIL = `[${C.email}](mailto:${C.email})`;

const SECTIONS: PolicySection[] = [
  {
    id: "digital",
    title: "Nothing is shipped",
    blocks: [
      {
        p: [
          "tonite sells access to events, activities and venues. We don't sell or ship physical goods, so there are no shipping charges, couriers or delivery addresses. Every ticket is digital.",
        ],
      },
    ],
  },
  {
    id: "when",
    title: "When and how you get your ticket",
    blocks: [
      {
        list: [
          "Your booking is confirmed on screen as soon as payment succeeds, usually within seconds.",
          "The ticket, with its QR code and booking code, is in Bookings in your account straight away.",
          "We also send a confirmation by WhatsApp or SMS to your mobile number, and by email to the email for tickets if you gave one.",
          "Free bookings and pay-at-venue bookings are confirmed and delivered the same way, at the moment you book.",
        ],
      },
    ],
  },
  {
    id: "event",
    title: "On the day",
    blocks: [
      {
        list: [
          "Show the QR code, on your phone or printed, at the entry. The host scans it, or types in the booking code printed below it.",
          "The service itself is delivered by the host at the venue, on the date and time shown on your ticket.",
          "At events that use tap cards, collect your card or wristband at the box office. Your entry for the days you booked is loaded onto it there.",
        ],
      },
    ],
  },
  {
    id: "missing",
    title: "If your ticket doesn't arrive",
    blocks: [
      {
        list: [
          "First check Bookings in your account, signed in with the number you booked with. The ticket is always there once the booking is confirmed.",
          "Messages can be delayed by your network or email provider. Check your spam folder for the email.",
          `If money left your account but there's no booking after 15 minutes, write to ${MAIL} or call ${C.phone} with the payment reference. If no booking was made, the payment is refunded automatically. See the [Cancellation & refund policy](/legal/refunds#timing).`,
        ],
      },
    ],
  },
];

export default function DeliveryPage() {
  return <PolicyDoc slug="delivery" intro="Tickets on tonite are digital. This page explains when and how they reach you." sections={SECTIONS} />;
}
