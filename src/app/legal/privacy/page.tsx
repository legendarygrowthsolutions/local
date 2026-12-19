import type { Metadata } from "next";
import { PolicyDoc } from "@/components/legal/policy-doc";
import type { PolicySection } from "@/lib/legal";
import { COMPANY as C, SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: `How ${SITE_NAME} collects, uses, shares and protects your personal data, and your rights.`,
  alternates: { canonical: "/legal/privacy" },
};

const MAIL = `[${C.email}](mailto:${C.email})`;

const SECTIONS: PolicySection[] = [
  {
    id: "who",
    title: "Who we are",
    blocks: [
      {
        p: [
          `${C.legalName} ("we", "us"), of ${C.city}, ${C.state}, India, runs ${SITE_NAME} and decides how personal data on it is used. Under the Digital Personal Data Protection Act, 2023 we are the "data fiduciary" for that data. This policy also follows the Information Technology Act, 2000 and the rules made under it.`,
          "It covers the website, accounts, bookings, messages we send, and the tools hosts use to run their events. It doesn't cover other companies' websites we link to, such as a partner where you book a sports court.",
        ],
      },
    ],
  },
  {
    id: "collect",
    title: "What we collect",
    blocks: [
      {
        h: "From you",
        list: [
          "Account: your mobile number, and if you add them, your name, email, date of birth, gender, city, interests and profile photo.",
          "Bookings: who the tickets are for (names, and phone numbers or emails if you add them), the email for tickets, answers to the host's questions at checkout, and your agreement to the host's event terms.",
          "Reviews and messages: reviews you write, messages through the contact form, and emails to support.",
          "Preferences: saved listings, hosts you follow, notification settings and tonite membership, with a record of the consent you gave when joining.",
        ],
      },
      {
        h: "Created when you use tonite",
        list: [
          "Booking history, check-ins at the entry, cancellations, refunds and no-show marks.",
          "At events that use tap cards: the card's number, the phone number it's linked to, top-ups, purchases, entry taps and refunds.",
          "Payment status and references from Razorpay. We never see or store your full card number, CVV, UPI PIN or bank login.",
          "A record of the messages we send you and whether they were delivered.",
          "Technical data: IP address, device and browser type, and the time of requests. We use it for security, to stop abuse and to fix problems.",
        ],
      },
      {
        h: "From hosts",
        list: [
          "Business and contact details, PAN, GSTIN, bank or UPI details for payouts, verification documents, and the phone numbers of team members and event staff they add.",
        ],
      },
    ],
  },
  {
    id: "use",
    title: "How we use it",
    blocks: [
      {
        p: ["We use personal data only for these purposes, and keep to what each one needs:"],
        list: [
          "To sign you in, by sending a one-time code by WhatsApp or SMS.",
          "To make, confirm, change and cancel bookings, and send your tickets and booking updates by WhatsApp, SMS and email.",
          "To take payments, make refunds, and pay hosts.",
          "To let hosts run their events: entry checks, tap cards, attendee lists.",
          "To answer support requests and complaints.",
          "To prevent fraud and abuse, such as fake accounts, coupon misuse and repeated no-shows.",
          "To meet legal, tax and accounting obligations.",
          "To send offers and event picks, only if you agreed, by joining the tonite club or switching on offers in your notification settings.",
          "To improve the service, using aggregated figures that don't identify you.",
        ],
      },
      {
        p: [
          "We rely on your consent, which you give when you sign up, book or join, and on the legitimate uses the law allows, such as meeting legal obligations. You can withdraw consent at any time (see [Your rights](#rights)). That doesn't affect what we did before, and we may then be unable to provide some services.",
        ],
      },
    ],
  },
  {
    id: "share",
    title: "Who we share it with",
    blocks: [
      {
        list: [
          "The host of an event or venue you book sees the attendee names, phone number, email for tickets and your answers to their questions, so they can let you in and contact you about the event. At tap-card events, the host's staff see card balances and activity.",
          "Payment: Razorpay processes payments and refunds. When a host collects payments in its own Razorpay account, that host also receives the payment details.",
          "Messages: Meta (WhatsApp Business) and our SMS provider deliver codes and booking messages; Resend delivers emails.",
          "Analytics: Microsoft Clarity, to see how people use the site (see Cookies below).",
          "Hosting and security: the servers and network services that run the site.",
          "Authorities, when the law requires it or to protect someone's safety.",
          "A buyer or successor, if our business is merged or sold. They would be bound by this policy.",
        ],
      },
      {
        p: [
          "Service providers may use the data only to provide their service to us. We don't sell personal data, and we don't share it with advertisers. Some providers process data outside India. We use them only where the law allows such transfers.",
        ],
      },
    ],
  },
  {
    id: "public-info",
    title: "What other people can see",
    blocks: [
      {
        list: [
          "Reviews you write are public, with the name on your profile.",
          "Your bookings, phone number and profile are never public.",
          "Some tap-card events have a page to check a card's balance online. If the host turns it on, anyone who enters the phone number linked to a card can see the card's balance and remaining entry credits. Some hosts also ask for a one-time code first. Transactions are shown only after the code is verified. If you'd rather this wasn't possible for your card, ask the host to link the card to your number only after the event.",
        ],
      },
    ],
  },
  {
    id: "cookies",
    title: "Cookies and storage on your device",
    blocks: [
      {
        list: [
          "One essential cookie keeps you signed in. It lasts 90 days from your last visit, and signing out removes it.",
          "Your city, theme (light or dark) and similar choices are stored on your device so the site remembers them.",
          "Razorpay's checkout, which opens when you pay, may set its own cookies to process the payment securely.",
          "Analytics: we use Microsoft Clarity to understand how people use the site, so we can fix what's confusing. It records how you move through public pages (clicks, scrolling, the pages you visit), masks what you type, and sets its own cookies. It isn't used on your account pages or on the host and staff consoles. Microsoft's privacy statement covers its use of this data.",
          "We don't use advertising cookies.",
        ],
      },
    ],
  },
  {
    id: "keep",
    title: "How long we keep it",
    blocks: [
      {
        list: [
          "Account and profile data: while your account is open.",
          "Booking, payment, refund and payout records: 8 years, as tax and accounting law requires.",
          "Host verification documents: while the host account is active and for 3 years after it closes.",
          "After these periods we delete the data or make it anonymous.",
        ],
      },
    ],
  },
  {
    id: "security",
    title: "How we protect it",
    blocks: [
      {
        p: [
          "Data is sent over encrypted connections (HTTPS) and stored on access-controlled servers. Staff and host team members see only what their role needs. Secrets and payment keys are kept out of the code. If a breach affects your personal data, we will tell you and the Data Protection Board of India as the law requires.",
        ],
      },
    ],
  },
  {
    id: "children",
    title: "Children",
    blocks: [
      {
        p: [
          "tonite is meant for adults. We don't knowingly create accounts for anyone under 18 without a parent's or guardian's consent, and we don't track children or show them targeted advertising. A parent who books for a child is responsible for the details they enter. If you think a child has given us data without consent, write to us and we'll delete it.",
        ],
      },
    ],
  },
  {
    id: "rights",
    title: "Your rights",
    blocks: [
      {
        list: [
          "See and correct your profile at any time from your account.",
          `Ask for a summary of the data we hold about you and who we've shared it with, have it corrected or completed, or have your account deleted, by writing to ${MAIL} from the number or email on your account.`,
          "Withdraw consent for offers any time: switch them off in your notification settings, or leave the tonite club from your profile.",
          "Nominate someone to exercise these rights if you die or become unable to.",
          "Complain to our grievance officer, and if you're not satisfied, to the Data Protection Board of India.",
        ],
      },
      {
        p: ["We reply within 30 days. Records we must keep by law (such as invoices and payment records) are kept even after an account is deleted, for the periods above."],
      },
    ],
  },
  {
    id: "changes",
    title: "Changes and contact",
    blocks: [
      {
        p: [
          "We'll update this policy when our practices change; the date at the top shows the latest version. If a change affects how we use data you've already given us, we'll tell you before it takes effect.",
          `Questions or requests: ${MAIL}. Complaints: our [grievance officer](/legal#grievance).`,
        ],
      },
    ],
  },
];

export default function PrivacyPage() {
  return <PolicyDoc slug="privacy" intro="This policy explains what personal data tonite collects, why, who sees it, how long we keep it, and how you can control it." sections={SECTIONS} />;
}
