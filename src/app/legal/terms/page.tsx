import type { Metadata } from "next";
import { PolicyDoc } from "@/components/legal/policy-doc";
import type { PolicySection } from "@/lib/legal";
import { COMPANY as C, SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Terms of use",
  description: `The terms for using ${SITE_NAME} and booking events and activities through it.`,
  alternates: { canonical: "/legal/terms" },
};

const MAIL = `[${C.email}](mailto:${C.email})`;

const SECTIONS: PolicySection[] = [
  {
    id: "about",
    title: "Who we are",
    blocks: [
      {
        p: [
          `${SITE_NAME} is operated by ${C.legalName}, a limited liability partnership based in ${C.city}, ${C.state}, India ("we", "us"). These terms apply when you browse the website, create an account or book anything through it. By doing any of those, you agree to them.`,
          "Hosts who list on tonite also agree to the [Terms for hosts](/legal/host-terms). How we handle personal data is in the [Privacy policy](/legal/privacy).",
        ],
      },
    ],
  },
  {
    id: "marketplace",
    title: "What tonite does",
    blocks: [
      {
        p: [
          "tonite is a marketplace. Events, workshops, classes, festivals, meetups and venues listed here are run by independent organisers and venues (\"hosts\"), not by us. The host is responsible for the event or venue: what happens there, its safety, its content, its permissions and licences, and for honouring your booking.",
          "We run the website, publish listings, take bookings, and in most cases collect payment on the host's behalf. Some listings, such as some sports courts, send you to another company's website to book. When that happens, that company's terms and policies apply to the booking, not ours.",
        ],
      },
    ],
  },
  {
    id: "account",
    title: "Your account",
    blocks: [
      {
        list: [
          "You sign in with your mobile number and a one-time code we send by WhatsApp or SMS. Anyone who can read those codes can use your account, so keep your phone secure.",
          "You can look around and fill in a booking without an account. We ask you to verify your number just before you pay, and that creates your account if you don't have one.",
          "You stay signed in on a device for 90 days from your last visit. Sign out from your profile on any shared device.",
          "You must be 18 or older to book, or book with a parent's or guardian's permission. Some events have their own age limits, shown on the listing.",
          "Give accurate details. Hosts may check the name on a booking at the entry.",
        ],
      },
    ],
  },
  {
    id: "bookings",
    title: "Bookings and prices",
    blocks: [
      {
        list: [
          "Prices are set by hosts and shown in Indian rupees. We add a convenience fee and GST on that fee. The full amount, including both, is shown before you pay.",
          "A booking is confirmed only when payment succeeds (or, for free and pay-at-venue bookings, when we confirm it) and you get a booking code.",
          "Tickets and slots are held for a few minutes while you pay. If the timer runs out, the hold is released and someone else can book them.",
          "Coupons and member offers are subject to the conditions shown with them, one per booking unless stated, and can be withdrawn at any time. Misused discounts can be reversed.",
          "Hosts may set a limit on how many tickets one person can buy.",
        ],
      },
      {
        h: "Event terms set by the host",
        p: [
          "A host can add its own terms to a listing, such as entry rules, a dress code or what you may bring. They are shown at checkout, and some hosts ask you to tick a box to accept them. Those terms apply to the event alongside these terms. If they conflict with these terms or with the [Cancellation & refund policy](/legal/refunds), our terms and policy win, and nothing in a host's terms takes away your rights under Indian law.",
        ],
      },
      {
        h: "Private events",
        p: [
          "Some events are private: they don't appear in search and open only with a link or a password from the host. Don't share the link or password if the host asks you not to. The same terms apply to private events.",
        ],
      },
    ],
  },
  {
    id: "payments",
    title: "Payments",
    blocks: [
      {
        list: [
          "Online payments are processed by Razorpay, a licensed payment aggregator. We never see or store your card number, UPI PIN or bank login.",
          "For most listings, we collect the payment on the host's behalf and pay the host later. Some hosts collect payments directly in their own Razorpay account. In that case the host is the one who receives your money and any refund is made from the host's account, but you book, cancel and ask for help through tonite in exactly the same way.",
          "If money leaves your account but the booking isn't confirmed, the payment is refunded automatically. See the [Cancellation & refund policy](/legal/refunds).",
        ],
      },
    ],
  },
  {
    id: "pay-at-venue",
    title: "Paying at the venue",
    blocks: [
      {
        p: [
          "Some hosts let you book online and pay when you arrive. If you choose this, the booking is confirmed without any payment to us. You pay the ticket value only (no convenience fee, no coupon), and entry is at the host's discretion until you have paid. The host collects the money; we don't, and we aren't a party to that payment. We aren't responsible if a host refuses entry for non-payment, and there's no refund from us for a pay-at-venue booking because nothing was paid to us.",
          "If you don't turn up for a pay-at-venue booking, the host can record you as a no-show. After two no-shows on your account, across all hosts, the pay-at-venue option is withdrawn and you'll need to pay online.",
        ],
      },
    ],
  },
  {
    id: "changes",
    title: "Changes, rescheduling and cancellations",
    blocks: [
      {
        list: [
          "You can cancel a booking from its page while the listing's cancellation policy allows it. What you get back is set out in the [Cancellation & refund policy](/legal/refunds).",
          "Where a listing allows it, you can move a booking to another date or slot from its page, within the limits shown (for example, up to a number of hours before it starts, at the same or a lower price, and a limited number of times).",
          "If a host cancels an event or slot, you get a full refund of what you paid, including the convenience fee.",
          "If a host changes the date, time or venue in a material way, you can cancel for a full refund.",
          "Hosts may move or cancel bookings for safety, weather, or reasons outside their control. We'll tell you by WhatsApp, SMS or email as soon as we know.",
        ],
      },
    ],
  },
  {
    id: "festivals",
    title: "Festivals and tap cards",
    blocks: [
      {
        p: [
          "At some festivals and large events the host issues a tap card or wristband at the box office. It can hold your entry for each day you booked, and money for food, drinks and activities at that event. When an event uses tap cards, these rules apply:",
        ],
        list: [
          "The card is issued and run by the host. Top-ups are paid to the host's staff at the event (cash, UPI or card); tonite provides the software only. Any card fee is shown before the card is issued.",
          "The balance can be spent only at that event, at the stalls and counters that accept the card. It is not money in a bank account, earns no interest, and can't be transferred to another event or withdrawn as cash, except where the host decides to refund it.",
          "Unless the host announces otherwise, any balance left on the card after the event's last day is forfeited. Spend it or ask the host's staff about a refund before you leave.",
          "If you lose your card, tell the box office straight away. They can block it and move what's left to a new card. Anything spent before you reported the loss can't be recovered.",
          "Purchases at stalls are sold by the host or by the stall vendor, not by tonite. Questions about a stall bill, including refunds, go to the host's staff at the event.",
          "Entry credits loaded on a card replace the QR ticket for those days. Once used, a day's entry can't be used again or refunded.",
          "If the host turns it on, you can check your card's balance online by entering the phone number linked to the card. See the [Privacy policy](/legal/privacy#public-info) for what that page shows.",
        ],
      },
    ],
  },
  {
    id: "club",
    title: "tonite membership",
    blocks: [
      {
        p: [
          "Membership of the tonite club is free. By joining, you agree to get occasional messages from us about events, offers and picks by WhatsApp, SMS and in your tonite inbox. Member offers are subject to their conditions and can change or end at any time. You can leave anytime from your profile; leaving stops those messages.",
        ],
      },
    ],
  },
  {
    id: "content",
    title: "Reviews and what you post",
    blocks: [
      {
        list: [
          "Reviews must be about your own experience, honest, and free of abuse, hate, personal data about others, and advertising. We may refuse, edit for length or remove any review that breaks these rules.",
          "By posting a review, photo or other content, you allow us to display, reproduce and adapt it on tonite and in our marketing, without payment, for as long as it stays on the platform. You keep ownership of it.",
          "Listings, photos, logos and the tonite name and design belong to us or to the hosts who supplied them. Don't copy or reuse them without permission.",
        ],
      },
    ],
  },
  {
    id: "rules",
    title: "Things you can't do",
    blocks: [
      {
        list: [
          "Resell tickets for profit, or sell or transfer tickets where the listing says they can't be transferred.",
          "Use bots, scripts or scrapers to book, hold tickets or copy the site.",
          "Misuse coupons, member offers or refunds, or create several accounts to get around limits.",
          "Give false details, impersonate someone, or book with a payment method you aren't allowed to use.",
          "Harass hosts, staff or other guests, or use tonite for anything unlawful.",
        ],
        p: ["We may cancel bookings, withhold refunds obtained by fraud, and suspend or close accounts that do any of these things."],
      },
    ],
  },
  {
    id: "liability",
    title: "Liability",
    blocks: [
      {
        p: [
          "We work hard to keep listings accurate, but hosts write them and we can't guarantee every detail. We are not responsible for how a host runs an event or venue, or for loss, injury or damage there, except where the law says otherwise.",
          "Where we are liable to you, our liability is limited to the amount you paid us for the booking in question. We are not liable for indirect losses such as travel costs or lost earnings. Nothing in these terms limits liability that cannot be limited under Indian law.",
        ],
      },
    ],
  },
  {
    id: "law",
    title: "Changes, governing law and complaints",
    blocks: [
      {
        p: [
          "We may update these terms. The date at the top shows the latest version, and we'll tell you about important changes before they take effect. Bookings already made stay under the terms that applied when you made them.",
          `These terms are governed by the laws of India. Courts in ${C.city} have exclusive jurisdiction, subject to your right to approach a consumer commission under the Consumer Protection Act, 2019.`,
          `For help, write to ${MAIL}. For complaints, contact our [grievance officer](/legal#grievance).`,
        ],
      },
    ],
  },
];

export default function TermsPage() {
  return <PolicyDoc slug="terms" intro="Please read these terms before you book. The short version: hosts run the events, we run the platform, prices and refund rules are shown before you pay, and you can always reach a person if something goes wrong." sections={SECTIONS} />;
}
