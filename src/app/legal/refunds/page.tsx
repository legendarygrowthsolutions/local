import type { Metadata } from "next";
import { connection } from "next/server";
import { PolicyDoc, TestPaymentsNotice } from "@/components/legal/policy-doc";
import type { PolicySection } from "@/lib/legal";
import { config } from "@/lib/config";
import { COMPANY as C, SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Cancellation & refund policy",
  description: `When you can cancel a booking on ${SITE_NAME}, what is refunded and how long it takes.`,
  alternates: { canonical: "/legal/refunds" },
};

const MAIL = `[${C.email}](mailto:${C.email})`;

const SECTIONS: PolicySection[] = [
  {
    id: "summary",
    title: "At a glance",
    blocks: [
      {
        list: [
          "Every listing shows its cancellation policy before you pay.",
          "You cancel from the booking page, in a couple of taps, while the policy allows it.",
          "The ticket value is refunded as the policy says. The convenience fee is refunded only if the host cancels.",
          "Refunds reach your original payment method within 5 to 7 working days.",
          "If the host cancels, you get everything back, including the convenience fee.",
        ],
      },
    ],
  },
  {
    id: "policies",
    title: "Cancellation policies",
    blocks: [
      {
        p: ["Hosts choose one of these for each listing. The one that applies is shown on the listing and again before you pay:"],
        list: [
          "Full refund until a cut-off: cancel up to the stated number of hours before the start and get the full ticket value back. After the cut-off, no refund.",
          "Partial refund: cancel up to the stated time and get the stated share of the ticket value back.",
          "No refund: the booking can't be cancelled for a refund. You may still be able to move it to another date if the listing allows rescheduling.",
        ],
      },
      {
        p: [
          "Cut-off times are counted from the start time of your date or slot, in Indian time. Rescheduling, where offered, is often a better option than cancelling: see the [Terms of use](/legal/terms#changes).",
        ],
      },
    ],
  },
  {
    id: "how",
    title: "How to cancel",
    blocks: [
      {
        list: [
          "Open Bookings, choose the booking, and tap Cancel booking. You'll see the exact refund before you confirm.",
          `If the button isn't there or something looks wrong, write to ${MAIL} with your booking code.`,
          "A cancelled booking's QR code stops working straight away.",
        ],
      },
    ],
  },
  {
    id: "what",
    title: "What is refunded",
    blocks: [
      {
        list: [
          "The refundable share of the ticket value, after any discount you received. A coupon used on a cancelled booking isn't given back.",
          "The convenience fee and the GST on it are not refunded when you cancel, because the booking service has been provided. They are refunded in full when the host cancels or makes a material change.",
          "For a festival or multi-day pass, only the unused part can be refunded. Days already entered, and entry credits already used on a tap card, are not refundable.",
          "Add-ons follow the policy of the booking they were bought with.",
        ],
      },
    ],
  },
  {
    id: "host-cancels",
    title: "When the host cancels or changes the event",
    blocks: [
      {
        list: [
          "If a host cancels an event, a date or a slot, every booking for it is cancelled and refunded in full, including the convenience fee. You don't need to ask.",
          "If a host changes the date, time or venue in a material way, you can cancel for a full refund from the booking page, or by writing to us, before the new start time.",
          "If an event is stopped part way through for reasons outside the host's control (such as weather or an order from the authorities), any refund is at the host's discretion, and we'll help you reach the host.",
        ],
      },
    ],
  },
  {
    id: "timing",
    title: "How and when you get your money",
    blocks: [
      {
        list: [
          "Refunds go back to the payment method you used: the same card, UPI account, wallet or bank account. We can't refund to a different account.",
          "We send the refund to the payment provider as soon as the booking is cancelled. It usually shows in your account within 5 to 7 working days; some banks take a little longer.",
          "If a host collects payments in its own Razorpay account, the refund is made from the host's account on the same timeline. If it doesn't arrive, tell us and we'll follow it up.",
          `If money was taken but no booking was confirmed (for example, the payment finished after the hold ran out), it is refunded automatically. If you don't see it within 7 working days, write to ${MAIL} with the payment reference from your bank or UPI app.`,
        ],
      },
    ],
  },
  {
    id: "not-refundable",
    title: "What isn't refunded",
    blocks: [
      {
        list: [
          "Bookings you don't turn up for, or arrive too late for, unless the listing says otherwise.",
          "Entry refused because you broke the event's rules or the host's age limit, or behaved unsafely.",
          "Pay-at-venue bookings: nothing was paid to us, so there is nothing for us to refund. Money paid to the host at the venue is between you and the host.",
          "Bookings made on another company's website (for example, sports courts booked through a partner). Their refund policy applies.",
        ],
      },
    ],
  },
  {
    id: "festivals",
    title: "Festival tap cards and stall purchases",
    blocks: [
      {
        p: [
          "At events that use tap cards, money put on a card and purchases at stalls are handled by the host and its staff at the event, not through tonite. Ask at the box office for a refund of a top-up or a card fee, and at the stall for a stall bill. Unless the host announces otherwise, any balance left after the event's last day is forfeited, so please spend it or ask for a refund before you leave. More detail is in the [Terms of use](/legal/terms#festivals).",
        ],
      },
    ],
  },
  {
    id: "help",
    title: "Need help?",
    blocks: [
      {
        p: [`Write to ${MAIL} or call ${C.phone} with your booking code. We reply within two working days. If you're not happy with the answer, contact our [grievance officer](/legal#grievance).`],
      },
    ],
  },
];

export default async function RefundsPage() {
  await connection(); // the payment mode is read at runtime
  return (
    <PolicyDoc
      slug="refunds"
      intro="This policy covers bookings paid online through tonite: tickets, passes, workshops, classes and slots. It applies alongside the cancellation terms shown on each listing."
      notice={config.paymentProvider() === "test" ? <TestPaymentsNotice /> : undefined}
      sections={SECTIONS}
    />
  );
}
