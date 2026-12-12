import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  AtSign,
  BadgeCheck,
  BarChart3,
  Banknote,
  BellRing,
  Building2,
  CalendarRange,
  Check,
  ChevronDown,
  Dumbbell,
  Globe,
  MessageCircle,
  Store,
  FileCheck2,
  Link2,
  Megaphone,
  Palette,
  QrCode,
  Repeat,
  ScanLine,
  Share2,
  Sparkles,
  Ticket,
  Users,
  Wallet,
} from "lucide-react";
import { getSessionUser } from "@/lib/session";
import { memberships } from "@/services/host";
import { abs, JsonLd } from "@/lib/seo";
import { SITE_NAME } from "@/lib/utils";
import { AppChrome } from "@/components/layout/app-chrome";
import { Button } from "@/components/ui/button";
import { ConsolePreview } from "@/components/host/landing/console-preview";
import { SectionNav } from "@/components/host/landing/section-nav";
import "./for-hosts.css";

export const metadata: Metadata = {
  title: "Host with us: sell tickets, fill courts, get paid",
  description:
    "Free events are free. List events, workshops and sports courts, sell tickets, add tickets sold on other channels, check guests in with QR, take payments online or at the venue, and get paid weekly. Free to list.",
  alternates: { canonical: abs("/for-hosts") },
};

/** Where the main call to action goes, depending on who's looking. */
async function cta() {
  const user = await getSessionUser();
  if (!user) return { href: "/login?next=/host/apply", label: "Start hosting, it's free" };
  const ms = await memberships(user.id);
  if (ms.some((m) => m.host.status === "approved")) return { href: "/host", label: "Open your host console" };
  if (ms.some((m) => m.member.role === "owner")) return { href: "/host/apply", label: "Check your application" };
  if (!user.name) return { href: "/onboarding?next=/host/apply", label: "Start hosting, it's free" };
  return { href: "/host/apply", label: "Start hosting, it's free" };
}

const AUDIENCE = [
  { icon: Sparkles, title: "Event organisers", body: "Gigs, comedy, festivals, screenings, single or multi-day, with tiers and season passes." },
  { icon: Palette, title: "Workshops & classes", body: "One-off sessions or recurring batches, with seats per batch and your own sign-up questions." },
  { icon: Users, title: "Communities & meetups", body: "Free RSVPs, team registrations and runs. Know who's coming before they arrive." },
  { icon: Dumbbell, title: "Sports venues", body: "Courts and turfs booked by the slot, any-court auto-pick, walk-ins and bulk blocks." },
];

type Feature = { icon: typeof Ticket; title: string; body: string };
type Pillar = { id: string; eyebrow: string; title: string; lede: string; features: Feature[] };

const PILLARS: Pillar[] = [
  {
    id: "organisation",
    eyebrow: "Your organisation",
    title: "Set up once. Run it as a team.",
    lede: "Apply as an organiser or a venue. We verify every host, so guests know they're booking with someone real.",
    features: [
      { icon: FileCheck2, title: "Verified in a day", body: "Tell us who you are and what you run. Add PAN, bank details and GSTIN when you want to sell paid tickets." },
      { icon: Users, title: "Owners and managers", body: "Invite your team by phone number. Managers run bookings and check-in. Revenue, payouts and settings stay with owners." },
      { icon: Link2, title: "Your own page", body: "One link for your bio (/b/your-name) with every live event and venue, follow and share buttons." },
      { icon: Building2, title: "More than one brand", body: "Part of several teams? Switch between them from the console without logging out." },
    ],
  },
  {
    id: "events",
    eyebrow: "Host events",
    title: "Any format, one simple wizard.",
    lede: "Pick how people book and the listing builds itself around it. We review each listing before it goes live.",
    features: [
      { icon: Ticket, title: "Tickets, tiers and passes", body: "Single-day, multi-day and season passes, with ticket tiers, per-order limits and 'few left' signals." },
      { icon: Repeat, title: "Recurring batches", body: "Weekly classes and timed-entry slots, each with its own capacity." },
      { icon: Check, title: "Free RSVPs and teams", body: "Free events cost nothing to run, with a capacity cap if you want one. Team registration for leagues and tournaments." },
      { icon: CalendarRange, title: "Courts by the slot", body: "30 or 60 minute slots, opening hours per court, peak and off-peak prices, and a calendar to block maintenance." },
    ],
  },
  {
    id: "tickets",
    eyebrow: "Ticket & booking management",
    title: "Every booking, in one place.",
    lede: "Search, filter and act on bookings from any phone. Nothing oversells, even when everyone books at once.",
    features: [
      { icon: ScanLine, title: "QR check-in", body: "Scan tickets with your phone camera, or type the booking code. Check-in shows who's in and who's still due." },
      { icon: QrCode, title: "Walk-ins and phone bookings", body: "Record bookings yourself, for courts or tickets, paid in cash, UPI, card, later or complimentary." },
      { icon: CalendarRange, title: "Bulk book and block", body: "Block a time across a date range, chosen weekdays and several courts in one go." },
      { icon: Repeat, title: "Edits and reschedules", body: "Extend a booking, add extras, move it to another slot or date, or cancel with your refund share. Every change is logged." },
    ],
  },
  {
    id: "payments",
    eyebrow: "Payment management",
    title: "Get paid, online or at the door.",
    lede: "Guests pay securely online. You see every rupee, and payouts land in your bank account each week.",
    features: [
      { icon: Wallet, title: "Online payments", body: "UPI, cards and netbanking at checkout. Attendees pay the convenience fee, not you." },
      { icon: Banknote, title: "Pay at the venue", body: "Switch on cash at the venue if you want. Mark bookings paid in one tap, or flag no-shows." },
      { icon: BadgeCheck, title: "Weekly payouts", body: "Clear weekly statements of ticket value less refunds, paid to your bank or UPI, with UTR and TDS on record." },
      { icon: BarChart3, title: "Reports", body: "Bookings and revenue by day, online versus venue, popular hours, court occupancy and repeat guests. Export to CSV." },
    ],
  },
  {
    id: "promote",
    eyebrow: "Promote",
    title: "Get found by people looking for a plan.",
    lede: `${SITE_NAME} is where people in your city look for something to do this weekend. Your listing meets them there.`,
    features: [
      { icon: Megaphone, title: "Discovery built in", body: "Listings show up in city search, categories, 'This weekend' and 'Near you' rails, and on Google." },
      { icon: Sparkles, title: "Homepage features", body: "Standout listings get picked for the city homepage and curated rails." },
      { icon: BellRing, title: "Followers", body: "Guests follow you and see your listings in their 'From hosts you follow' row." },
      { icon: Share2, title: "Share anywhere", body: "Every listing and your host page have share links and rich previews for WhatsApp and Instagram." },
    ],
  },
];

const STEPS = [
  { title: "Apply", body: "Tell us about your organisation. It takes about five minutes." },
  { title: "Get verified", body: "Our team reviews every host, usually within a day." },
  { title: "List", body: "Create your first event or venue. Free listings go live once reviewed." },
  { title: "Get paid", body: "Add PAN and bank details to sell paid tickets. Payouts every week." },
];

const FAQ = [
  { q: "What does it cost to host?", a: "Free events, RSVPs and meetups cost nothing, for you or your guests. On paid bookings the guest pays a convenience fee, shown as a separate line at checkout, so the ticket price you set is the ticket value you're paid on." },
  { q: "Can I add tickets I sold somewhere else?", a: "Yes. Record tickets sold on WhatsApp, Instagram, at the door or on another site from your console. They come off your capacity so nothing oversells, the guest gets a QR ticket, and everyone checks in from the same list. Money you collected yourself stays outside payouts, and we charge nothing on it." },
  { q: "When can I sell paid tickets?", a: "As soon as your PAN and bank details are verified. Until then you can run free events and RSVPs." },
  { q: "When do I get paid?", a: "Payouts run weekly. Each statement shows the ticket value for the week less any refunds, and is paid to the bank account or UPI ID you add." },
  { q: "Can I take cash at the venue?", a: "Yes. Turn on pay at the venue in Settings. Those bookings are flagged in your console so your team collects before check-in." },
  { q: "Can my staff use it without seeing revenue?", a: "Yes. Invite them as managers. They handle bookings and check-in, and money is hidden from them." },
  { q: "Which cities are you in?", a: "We're live in Nagpur, with more cities coming soon. You can apply from anywhere and we'll let you know when your city opens." },
];

export default async function ForHosts() {
  const go = await cta();
  return (
    <AppChrome>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <main className="mx-auto flex max-w-[1280px] flex-col gap-16 pb-10 md:gap-24 md:px-8 md:pt-8">
        {/* Hero */}
        <section className="relative overflow-hidden bg-feature px-5 pb-10 pt-10 text-white md:rounded-[32px] md:px-12 md:py-16 lg:grid lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:items-center lg:gap-12">
          <span aria-hidden className="fh-float-slow absolute -right-28 -top-28 size-[440px] rounded-full bg-feature-2" />
          <span aria-hidden className="fh-float absolute right-[38%] top-10 size-20 rounded-full bg-spark/90 max-lg:hidden" />
          <div className="relative">
            <p className="fh-rise text-xs font-bold uppercase tracking-[0.12em] text-brand-soft">For organisers & venues</p>
            <h1 style={{ ["--i" as string]: 1 }} className="fh-rise mt-3 font-display text-[40px] font-bold leading-[1.02] md:text-6xl">
              You run it.
              <br />
              We fill it<span className="fh-dot text-spark">.</span>
            </h1>
            <p style={{ ["--i" as string]: 2 }} className="fh-rise mt-5 max-w-xl text-lg text-feature-muted">
              Set up your organisation, list events and courts, sell tickets, check guests in and get paid, all from your phone. Free to list.
            </p>
            <div style={{ ["--i" as string]: 3 }} className="fh-rise mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild variant="onDark" size="lg">
                <Link href={go.href}>
                  {go.label} <ArrowRight className="fh-arrow size-5" aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" className="bg-feature-3 hover:bg-feature-2">
                <a href="#how">How it works</a>
              </Button>
            </div>
            <ul style={{ ["--i" as string]: 4 }} className="fh-rise mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-feature-muted">
              {["Free events are free", "Verified within a day", "Weekly payouts"].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <Check className="size-4 text-brand-soft" aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </div>
          <ConsolePreview />
        </section>

        {/* Who it's for */}
        <section className="px-5 md:px-0" aria-labelledby="who">
          <SectionHead id="who" eyebrow="Who it's for" title="Built for people who make things happen" />
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {AUDIENCE.map((a) => (
              <div key={a.title} className="fh-card fh-in rounded-[var(--radius-card)] border border-line bg-surface p-6">
                <span className="fh-icon grid size-12 place-items-center rounded-2xl bg-tint text-brand">
                  <a.icon className="size-6" aria-hidden />
                </span>
                <h3 className="mt-4 font-display text-xl font-bold">{a.title}</h3>
                <p className="mt-1.5 text-[15px] text-muted">{a.body}</p>
              </div>
            ))}
          </div>
        </section>

        <FreeHighlight />
        <ChannelsHighlight />

        <SectionNav items={PILLARS.map((p) => ({ id: p.id, label: p.eyebrow }))} />

        {/* Feature pillars */}
        {PILLARS.map((p, i) => (
          <section key={p.id} id={p.id} aria-labelledby={`${p.id}-h`} className="scroll-mt-40 px-5 md:px-0 lg:grid lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16">
            <div className="lg:sticky lg:top-44 lg:self-start">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">
                {String(i + 1).padStart(2, "0")} · {p.eyebrow}
              </p>
              <h2 id={`${p.id}-h`} className="mt-2 font-display text-3xl font-bold leading-tight md:text-[40px]">
                {p.title}
              </h2>
              <p className="mt-3 max-w-md text-[17px] text-muted">{p.lede}</p>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:mt-0">
              {p.features.map((f) => (
                <div key={f.title} className="fh-card fh-in flex gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:flex-col sm:gap-3 sm:p-6">
                  <span className="fh-icon grid size-11 flex-none place-items-center rounded-xl bg-tint text-brand">
                    <f.icon className="size-5" aria-hidden />
                  </span>
                  <span>
                    <span className="block font-semibold">{f.title}</span>
                    <span className="mt-1 block text-[15px] text-muted">{f.body}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}

        <p className="-mt-6 px-5 text-center md:-mt-10 md:px-0">
          <Link href="/for-hosts/features" className="inline-flex items-center gap-1.5 font-semibold text-brand hover:underline">
            See every feature <ArrowRight className="size-4" aria-hidden />
          </Link>
        </p>

        {/* How it works */}
        <section id="how" aria-labelledby="how-h" className="scroll-mt-24 bg-surface px-5 py-12 md:rounded-[32px] md:border md:border-line md:px-12 md:py-14">
          <SectionHead id="how-h" eyebrow="How it works" title="From sign-up to first booking" />
          <ol className="relative mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <span aria-hidden className="fh-line absolute left-[22px] right-[12%] top-[21px] hidden h-0.5 rounded bg-brand/30 lg:block" />
            {STEPS.map((s, i) => (
              <li key={s.title} className="fh-step fh-in relative">
                <span className="fh-step-num relative grid size-11 place-items-center rounded-full bg-ink font-display text-lg font-bold text-white">{i + 1}</span>
                <h3 className="mt-4 font-display text-xl font-bold">{s.title}</h3>
                <p className="mt-1 text-[15px] text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Pricing */}
        <section aria-labelledby="pricing-h" className="px-5 md:px-0">
          <div className="grid gap-6 rounded-[28px] border border-line bg-surface p-6 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:items-center md:p-10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">Pricing</p>
              <h2 id="pricing-h" className="mt-2 font-display text-4xl font-bold leading-tight md:text-5xl">
                ₹0 to list<span className="text-brand">.</span>
              </h2>
              <p className="mt-3 text-[17px] text-muted">No setup fee, no monthly plan. On paid bookings, the guest pays a small convenience fee at checkout.</p>
            </div>
            <ul className="flex flex-col gap-3">
              {[
                "Free events and RSVPs: no fees, ever",
                "Tickets you sell on other channels: no fees",
                "Paid ticketing once your PAN and bank are verified",
                "Convenience fee and its GST paid by the attendee",
                "Weekly payouts with downloadable statements",
                "Console, check-in scanner and reports included",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3 text-[15px]">
                  <span className="fh-tickmark mt-0.5 grid size-6 flex-none place-items-center rounded-full bg-free-tint text-free">
                    <Check className="size-3.5" aria-hidden />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq-h" className="px-5 md:px-0 lg:grid lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16">
          <SectionHead id="faq-h" eyebrow="Questions" title="Good to know" />
          <div className="mt-6 flex flex-col divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface lg:mt-0">
            {FAQ.map((f) => (
              <details key={f.q} className="fh-faq group px-5 py-4 md:px-6">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown className="size-5 flex-none text-muted transition-[transform,color] duration-300 group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mt-2 text-[15px] text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="relative mx-5 overflow-hidden rounded-[28px] bg-feature px-6 py-12 text-center text-white md:mx-0 md:py-16">
          <span aria-hidden className="fh-float-slow absolute -left-20 -top-24 size-72 rounded-full bg-feature-2" />
          <span aria-hidden className="fh-float absolute -bottom-10 right-10 size-24 rounded-full bg-spark/90" />
          <div className="relative mx-auto max-w-xl">
            <h2 className="font-display text-3xl font-bold leading-tight md:text-5xl">Your next sell-out starts here.</h2>
            <p className="mt-3 text-feature-muted">Apply in five minutes. Live in Nagpur, more cities soon.</p>
            <Button asChild variant="onDark" size="lg" className="fh-shine mt-7">
              <Link href={go.href}>
                {go.label} <ArrowRight className="fh-arrow size-5" aria-hidden />
              </Link>
            </Button>
          </div>
        </section>
      </main>
    </AppChrome>
  );
}

function SectionHead({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) {
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">{eyebrow}</p>
      <h2 id={id} className="mt-2 font-display text-3xl font-bold leading-tight md:text-[40px]">
        {title}
      </h2>
    </div>
  );
}

/** "We don't want your money if you're not making any." */
function FreeHighlight() {
  const zeros = [
    ["Listing an event", "₹0"],
    ["Per RSVP", "₹0"],
    ["Monthly plan", "₹0"],
    ["Setup fee", "₹0"],
  ];
  return (
    <section aria-labelledby="free-h" className="px-5 md:px-0">
      <div className="fh-in grid gap-8 overflow-hidden rounded-[28px] border border-line bg-surface p-6 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-center md:p-12">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-free">Free events are free</p>
          <h2 id="free-h" className="mt-3 font-display text-[34px] font-bold leading-[1.05] md:text-[52px]">
            &ldquo;We don&apos;t want your money if you&apos;re not making any.&rdquo;
          </h2>
          <p className="mt-4 max-w-xl text-[17px] text-muted">
            Host free events, RSVPs, meetups and community runs at no cost to you or your guests. We only earn when you sell paid tickets, and even then
            the guest pays the convenience fee.
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-2.5">
          {zeros.map(([k, v], i) => (
            <li key={k} className="fh-card fh-in rounded-2xl border border-line bg-free-tint/60 p-4" style={{ ["--i" as string]: i }}>
              <p className="font-display text-4xl font-bold text-free">{v}</p>
              <p className="mt-1 text-sm font-semibold text-ink-2">{k}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** "More than a listing platform": tickets sold anywhere end up on one guest list. */
function ChannelsHighlight() {
  const channels = [
    { icon: MessageCircle, label: "WhatsApp", n: 38 },
    { icon: AtSign, label: "Instagram DMs", n: 24 },
    { icon: Store, label: "At the door", n: 17 },
    { icon: Globe, label: "Other ticket sites", n: 41 },
  ];
  return (
    <section aria-labelledby="channels-h" className="px-5 md:px-0">
      <div className="fh-in relative grid gap-10 overflow-hidden rounded-[28px] bg-feature p-6 text-white md:p-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:items-center">
        <span aria-hidden className="fh-float-slow absolute -bottom-32 -right-24 size-[360px] rounded-full bg-feature-2" />
        <div className="relative">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand-soft">More than a listing platform</p>
          <h2 id="channels-h" className="mt-3 font-display text-[34px] font-bold leading-[1.05] md:text-[52px]">
            Complete ticketing, wherever you sell<span className="text-spark">.</span>
          </h2>
          <p className="mt-4 max-w-xl text-[17px] text-feature-muted">
            Selling on WhatsApp, Instagram, at the door or on another site too? Add those tickets to your console. They come off your capacity so nothing
            oversells, each guest gets a QR ticket, and your team checks everyone in from one list.
          </p>
          <ul className="mt-6 flex flex-col gap-2 text-[15px]">
            {["Record any tier and quantity, paid or complimentary", "No fees on tickets you sold yourself", "One guest list, one scanner, one report"].map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <Check className="size-4 flex-none text-brand-soft" aria-hidden /> {t}
              </li>
            ))}
          </ul>
        </div>
        <div aria-hidden className="relative grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
          <ul className="flex flex-col gap-2">
            {channels.map((c, i) => (
              <li
                key={c.label}
                className="fh-channel flex items-center gap-3 rounded-2xl bg-feature-3 px-3.5 py-2.5 text-sm font-semibold transition-colors hover:bg-feature-2"
                style={{ ["--i" as string]: i }}
              >
                <c.icon className="size-4 text-brand-soft" />
                <span className="flex-1">{c.label}</span>
                <span className="tabular-nums text-feature-muted">{c.n}</span>
              </li>
            ))}
          </ul>
          <div className="relative hidden h-40 w-10 sm:block">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="fh-flow absolute left-0 size-2 rounded-full bg-spark" style={{ ["--i" as string]: i, top: `${12 + i * 25}%` }} />
            ))}
          </div>
          <div className="rounded-[22px] bg-surface p-5 text-ink shadow-2xl shadow-black/30">
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted">Guest list</p>
            <p className="mt-1 font-display text-4xl font-bold tabular-nums">
              {channels.reduce((a, c) => a + c.n, 0) + 96}
              <span className="text-base font-semibold text-muted"> / 250</span>
            </p>
            <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-field">
              <span className="fh-fill bg-brand" style={{ width: "38%" }} />
              <span className="fh-fill bg-spark" style={{ width: "48%", ["--i" as string]: 1 }} />
            </div>
            <div className="mt-2.5 flex justify-between text-xs font-semibold text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-brand" /> On {SITE_NAME} 96
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-spark" /> Other channels 120
              </span>
            </div>
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-free-tint px-3 py-2 text-xs font-bold text-free">
              <ScanLine className="size-4" /> One scanner for everyone
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
