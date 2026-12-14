import type { Metadata } from "next";
import { PolicyDoc } from "@/components/legal/policy-doc";
import type { PolicySection } from "@/lib/legal";
import { COMPANY as C, SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Terms for hosts",
  description: `The terms for organisers and venues who list events, activities and venues on ${SITE_NAME}.`,
  alternates: { canonical: "/legal/host-terms" },
};

const MAIL = `[${C.email}](mailto:${C.email})`;

const SECTIONS: PolicySection[] = [
  {
    id: "scope",
    title: "Who these terms are for",
    blocks: [
      {
        p: [
          `These terms apply to anyone who lists an event, activity or venue on ${SITE_NAME} ("you", the "host"), and to the team members and event staff you add. They are in addition to the [Terms of use](/legal/terms), the [Cancellation & refund policy](/legal/refunds) and the [Privacy policy](/legal/privacy). By applying to host or publishing a listing, you agree to them. Where we've signed a separate agreement with you, it wins where the two differ.`,
        ],
      },
    ],
  },
  {
    id: "verification",
    title: "Applying and verification",
    blocks: [
      {
        list: [
          "Give true and complete details about you or your business. Before you sell paid tickets, you must complete verification: PAN, bank or UPI details for payouts, and the documents we ask for.",
          "We may approve, ask for changes to, or turn down any application, and may verify details with third parties.",
          "Tell us straight away if your bank details, business or contact details change.",
        ],
      },
    ],
  },
  {
    id: "listings",
    title: "Your listings",
    blocks: [
      {
        list: [
          "Listings must be accurate and complete: what it is, where, when, prices, age limits, accessibility, and the cancellation policy you choose.",
          "You must have every permission, licence and insurance the event or venue needs, and the right to use every photo, logo and piece of text you upload.",
          "New listings and material changes to live listings (title, details, photos, location, prices, tickets) are reviewed before they go live. Operational changes, such as capacity and opening hours, apply immediately.",
          "Any event terms you add are shown to guests at checkout. They can't conflict with our terms or take away guests' legal rights.",
          "We may edit listings for format and clarity, and pause or remove any listing that breaks these terms, is misleading, or puts guests at risk.",
          "You grant us a free licence to show, reproduce and adapt your listing content on tonite and in our marketing while it's listed.",
        ],
      },
    ],
  },
  {
    id: "bookings",
    title: "Honouring bookings",
    blocks: [
      {
        list: [
          "Honour every confirmed booking. Admit guests with a valid ticket, QR code or tap-card credit.",
          "If you cancel an event, date or slot, cancel it on tonite so guests are told and refunded. Guests get a full refund, including the convenience fee. We may recover the cost of refunds from you, and repeated cancellations can lead to suspension.",
          "If you make a material change to the date, time or venue, guests may cancel for a full refund.",
          "Refunds for guest cancellations follow the policy shown on your listing at the time of booking. You can't change it for bookings already made.",
        ],
      },
    ],
  },
  {
    id: "money",
    title: "Fees, payments and payouts",
    blocks: [
      {
        list: [
          "You set the ticket price. We charge guests a convenience fee, plus GST on that fee, on top of it. Unless we've agreed otherwise in writing, that fee is how we're paid, and you receive the ticket value.",
          "Paid through tonite's account: we collect guests' payments on your behalf and pay you the ticket value of your bookings, less refunds and any amounts you owe us, on a weekly cycle, to your verified bank or UPI account. Each payout comes with a statement.",
          "Paid through your own Razorpay account: if you connect your own account, guests pay you directly and refunds are made from your account. You must keep enough balance for refunds. The convenience fee collected on those bookings belongs to us, and you agree we may deduct it from payouts or invoice you for it.",
          "Tax deducted at source, where it applies, is deducted and reported under your PAN. You are responsible for GST and other taxes on your tickets and sales, and for invoices to guests where the law requires them.",
          "We may hold a payout while we look into fraud, a chargeback, a dispute or a breach of these terms, and may recover chargebacks and refunds we've paid on your behalf.",
        ],
      },
    ],
  },
  {
    id: "offline",
    title: "Cash at the venue and bookings you record",
    blocks: [
      {
        list: [
          "If you switch on cash at the venue, the money for those bookings is collected by you alone. We collect nothing and owe nothing for them, and we aren't liable if a guest doesn't pay or doesn't turn up.",
          "Mark these bookings paid or no-show truthfully. No-show marks affect guests' accounts.",
          "Walk-in and phone bookings you record in the host console, and the money you take for them, are your own. They never enter payouts.",
        ],
      },
    ],
  },
  {
    id: "festivals",
    title: "Festivals and tap cards",
    blocks: [
      {
        p: ["If you run an event with tap cards, a box office or stalls using tonite's tools:"],
        list: [
          "You issue the cards, and you collect and hold the money guests put on them. tonite provides the software only. You are responsible for balances, refunds of top-ups, card fees, and what happens to unspent balances, and must tell guests these rules clearly before they top up.",
          "Stall vendors you add sell to guests as you or as themselves, not as tonite. You are responsible for them having the licences their stalls need (such as FSSAI for food), and for their pricing, taxes and refunds.",
          "You decide who on your staff can issue cards, top up, charge, refund and see figures. You are responsible for everything done under your staff's logins.",
          "If you switch on the public balance page, guests can check a card's balance with the linked phone number. Choose whether a one-time code is needed.",
        ],
      },
    ],
  },
  {
    id: "data",
    title: "Guest data",
    blocks: [
      {
        list: [
          "You'll see guests' names, phone numbers, emails and answers to your questions. Use them only to run the booking and the event, and to contact guests about it.",
          "Don't sell guest data, add guests to marketing lists, or message them about other things without their consent. Send promotional messages only through tonite's tools, which respect opt-outs.",
          "Keep the data secure, limit it to the team members who need it, delete exports once you're done with them, and follow the Digital Personal Data Protection Act, 2023.",
          "Tell us within 24 hours if you think guest data you hold has been lost or misused.",
        ],
      },
    ],
  },
  {
    id: "team",
    title: "Your team",
    blocks: [
      {
        p: [
          "You can add team members and event staff with roles. Each acts on your behalf, and you're responsible for what they do. Remove people who no longer work with you.",
        ],
      },
    ],
  },
  {
    id: "ending",
    title: "Suspension and ending",
    blocks: [
      {
        list: [
          "You can stop hosting at any time. Bookings already made must still be honoured or cancelled with full refunds.",
          "We may suspend or close a host account, and hide its listings, for breach of these terms, fraud, repeated cancellations or complaints, or risk to guests. Where we can, we'll tell you why and give you a chance to respond.",
          "Money owed either way is settled after all bookings and refunds have closed.",
        ],
      },
    ],
  },
  {
    id: "liability",
    title: "Responsibility and liability",
    blocks: [
      {
        p: [
          "You're responsible for your events and venues, including the safety of guests and staff. You agree to cover our losses and costs from claims caused by your events, listings, content, breach of these terms, or breach of the law.",
          "We provide tonite as it is. We work to keep it running but don't guarantee it will be uninterrupted. Our total liability to you in any 12-month period is limited to the fees we earned from your bookings in that period. These terms are governed by the laws of India, and courts in " + C.city + " have exclusive jurisdiction.",
          `Questions about these terms: ${MAIL}.`,
        ],
      },
    ],
  },
];

export default function HostTermsPage() {
  return <PolicyDoc slug="host-terms" intro="These terms explain what we expect from organisers and venues who sell through tonite, and what you can expect from us." sections={SECTIONS} />;
}
