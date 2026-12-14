import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays, Check, ChevronDown, ClipboardList, EyeOff, KeyRound, Link2, Lock, MapPin, QrCode, RefreshCw, ScanLine, Ticket, Zap, type LucideIcon } from "lucide-react";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { SITE_NAME } from "@/lib/utils";
import { AppChrome } from "@/components/layout/app-chrome";
import { Button } from "@/components/ui/button";
import "../for-hosts/for-hosts.css";

const PATH = "/private-events";
const TITLE = "Private events: invite by link, with an optional password";
const DESCRIPTION = `Host a private event on ${SITE_NAME}: it never shows up on the site or in search, guests open it from your link or QR code, and you can add a password. Free RSVPs or paid tickets.`;
const START = "/organiser/start";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: abs(PATH) },
  // Setting openGraph replaces the root layout's, so the shared fields are repeated here.
  openGraph: { title: TITLE, description: DESCRIPTION, url: abs(PATH), siteName: SITE_NAME, locale: "en_IN", type: "website" },
};

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: EyeOff, title: "Never listed", body: "A private event stays off the home page, category pages, search and Google. There is no public page for it at all." },
  { icon: Link2, title: "One link to share", body: "Every private event gets its own link. Send it on WhatsApp, in an email or in a group chat." },
  { icon: QrCode, title: "QR code included", body: "Print the QR code on an invite or show it on a screen. It opens the same private page." },
  { icon: KeyRound, title: "Optional password", body: "Add a password so a forwarded link isn't enough. Guests enter it once, then see the event." },
  { icon: RefreshCw, title: "Replace the link any time", body: "Link ended up in the wrong place? Make a new one and the old link stops working straight away." },
  { icon: Ticket, title: "Free RSVP or paid tickets", body: "Collect RSVPs for free, or sell tickets once your account is verified for payments." },
  { icon: ClipboardList, title: "Questions for guests", body: "Ask for a meal choice, a plus-one's name or anything else when guests RSVP or book." },
  { icon: ScanLine, title: "Guest list and check-in", body: "See who's coming as bookings arrive and scan tickets at the door from your phone." },
];

const STEPS = [
  { title: "Create the event", body: "Add a title, the date and a few lines about it. The place is optional." },
  { title: "Pick free or paid", body: "Free RSVPs need nothing else. Paid tickets need a verified account." },
  { title: "Share the link", body: "Copy the link or the QR code. Add a password if you want one." },
  { title: "Welcome your guests", body: "Watch the guest list fill up and check people in at the door." },
];

const USES = ["Birthdays and house parties", "Wedding functions", "Office offsites", "Supper clubs", "Members-only meetups", "Closed workshops", "Alumni reunions", "Society and club events"];

const FAQ = [
  { q: "Who can see a private event?", a: "Only people who have its link. It isn't shown anywhere on the site, it doesn't come up in search, and search engines are told not to index it." },
  { q: "How does the password work?", a: "It's optional. When you set one, anyone opening the link is asked for it before they see any detail of the event, including its name. They enter it once on each device. Change or remove it whenever you like." },
  { q: "What if the link gets shared too widely?", a: "Make a new link from the event's page in your console. The old link stops working immediately. Bookings already made are kept." },
  { q: "Does a private event need approval?", a: "No. Private events skip the review queue and can take bookings as soon as you create them." },
  { q: "What does it cost?", a: "Free events and RSVPs cost nothing. On paid tickets, the guest pays a small convenience fee at checkout." },
  { q: "Do guests need an account?", a: "Guests sign in with their phone number to RSVP or book, so you get a real guest list and they get their ticket." },
];

export default function PrivateEventsLanding() {
  return (
    <AppChrome>
      <JsonLd
        data={[
          breadcrumbs([
            { name: "Host with us", path: "/for-hosts" },
            { name: "Private events", path: PATH },
          ]),
          { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
        ]}
      />
      <main className="mx-auto flex max-w-[1280px] flex-col gap-14 pb-10 md:gap-20 md:px-8 md:pt-8">
        {/* Hero */}
        <section className="relative overflow-hidden bg-feature px-5 pb-10 pt-8 text-white md:rounded-[28px] md:px-12 md:py-14">
          <span aria-hidden className="fh-float-slow absolute -right-28 -top-28 size-[440px] rounded-full bg-feature-2" />
          <div className="relative grid items-center gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
            <div>
              <p className="fh-rise inline-flex items-center gap-2 text-sm font-semibold text-feature-muted">
                <Lock className="size-4" aria-hidden /> Private events
              </p>
              <h1 style={{ ["--i" as string]: 1 }} className="fh-rise mt-4 text-[40px] font-medium leading-[1.04] font-display-hero md:text-6xl">
                Invite who you want. Nobody else sees{" "}
                <span className="whitespace-nowrap">
                  it<span className="fh-dot text-spark">.</span>
                </span>
              </h1>
              <p style={{ ["--i" as string]: 2 }} className="fh-rise mt-5 max-w-xl text-lg text-feature-muted">
                A private event on {SITE_NAME} is never listed or searchable. Guests open it from your link or QR code, and you can lock it with a password.
              </p>
              <div style={{ ["--i" as string]: 3 }} className="fh-rise mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild variant="onDark" size="lg">
                  <Link href={START}>
                    Create a private event <ArrowRight className="fh-arrow size-5" aria-hidden />
                  </Link>
                </Button>
                <Button asChild size="lg" className="bg-feature-3 text-white hover:bg-feature-2">
                  <a href="#how">How it works</a>
                </Button>
              </div>
              <p style={{ ["--i" as string]: 4 }} className="fh-rise mt-4 text-sm text-feature-muted">
                Free for RSVPs. No approval wait.
              </p>
            </div>

            {/* What a guest sees: the invite, and the lock in front of it */}
            <div aria-hidden style={{ ["--i" as string]: 3 }} className="fh-rise relative mx-auto w-full max-w-[380px]">
              <div className="rounded-[24px] bg-surface p-5 text-ink shadow-[0_24px_60px_-20px_rgba(0,0,0,0.5)]">
                <span className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-tint px-2.5 text-xs font-semibold text-brand-ink">
                  <Lock className="size-3.5" /> Private event
                </span>
                <p className="mt-3 font-display text-2xl font-medium leading-tight">Rhea&apos;s 30th, rooftop dinner</p>
                <ul className="mt-4 flex flex-col gap-2.5 text-sm text-muted">
                  <li className="flex items-center gap-2.5">
                    <CalendarDays className="size-4 flex-none text-brand" /> Sat, 18 Jan · 7:30 pm
                  </li>
                  <li className="flex items-center gap-2.5">
                    <MapPin className="size-4 flex-none text-brand" /> Shared with invited guests
                  </li>
                </ul>
                <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl bg-field px-3.5 py-3">
                  <span className="truncate text-[13px] text-muted">tonite.in/x/9fK2…Qw7</span>
                  <span className="flex-none rounded-lg bg-surface px-2.5 py-1 text-xs font-semibold shadow-soft">Copy link</span>
                </div>
                <div className="mt-3 flex h-12 items-center justify-center rounded-2xl bg-action text-[15px] font-semibold text-on-action">RSVP</div>
              </div>
              <div className="fh-float absolute -bottom-6 -left-3 flex items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-ink shadow-[0_16px_40px_-16px_rgba(0,0,0,0.55)] sm:-left-8">
                <span className="grid size-9 place-items-center rounded-xl bg-tint text-brand">
                  <KeyRound className="size-4" />
                </span>
                <span>
                  <span className="block text-[13px] font-semibold">Password on</span>
                  <span className="block text-base leading-none tracking-[0.3em] text-muted">••••••</span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section aria-labelledby="features-h" className="px-5 md:px-0">
          <SectionHead id="features-h" eyebrow="What you get" title="Private by default, simple to share" />
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <li key={f.title} className="fh-card flex gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:flex-col sm:gap-3">
                <span className="fh-icon grid size-11 flex-none place-items-center rounded-xl bg-tint text-brand">
                  <f.icon className="size-5" aria-hidden />
                </span>
                <span>
                  <h3 className="font-semibold">{f.title}</h3>
                  <p className="mt-1 text-[15px] text-muted">{f.body}</p>
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* How it works */}
        <section id="how" aria-labelledby="how-h" className="scroll-mt-24 bg-surface px-5 py-12 md:rounded-[28px] md:border md:border-line md:px-12 md:py-14">
          <SectionHead id="how-h" eyebrow="How it works" title="From idea to invite in a few minutes" />
          <ol className="relative mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="fh-step relative">
                <span className="fh-step-num relative grid size-11 place-items-center rounded-full bg-ink text-lg font-semibold text-surface">{i + 1}</span>
                <h3 className="mt-4 font-display text-xl font-medium">{s.title}</h3>
                <p className="mt-1 text-[15px] text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Link vs link + password */}
        <section aria-labelledby="access-h" className="px-5 md:px-0">
          <SectionHead id="access-h" eyebrow="Two levels of privacy" title="Choose how closed it is" />
          <div className="mt-8 grid gap-3 md:grid-cols-2">
            {[
              { icon: Link2, title: "Link only", lede: "Anyone with the link can open the event and book.", points: ["Quickest for guests: one tap from the invite", "Good for friends, family and small groups", "Replace the link if it travels too far"] },
              { icon: KeyRound, title: "Link and password", lede: "The link opens a password screen. Nothing about the event shows until it's entered.", points: ["A forwarded link alone gets nobody in", "Guests enter the password once on each device", "Change it and everyone is asked again"] },
            ].map((o) => (
              <div key={o.title} className="rounded-[var(--radius-card)] border border-line bg-surface p-6 md:p-8">
                <span className="grid size-12 place-items-center rounded-2xl bg-tint text-brand">
                  <o.icon className="size-6" aria-hidden />
                </span>
                <h3 className="mt-4 font-display text-2xl font-medium">{o.title}</h3>
                <p className="mt-1.5 text-[15px] text-muted">{o.lede}</p>
                <ul className="mt-5 flex flex-col gap-3">
                  {o.points.map((t) => (
                    <li key={t} className="flex items-start gap-3 text-[15px]">
                      <span className="fh-tickmark mt-0.5 grid size-6 flex-none place-items-center rounded-full bg-free-tint text-free">
                        <Check className="size-3.5" aria-hidden />
                      </span>
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Uses */}
        <section aria-labelledby="uses-h" className="px-5 md:px-0 lg:grid lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:items-center lg:gap-16">
          <div>
            <SectionHead id="uses-h" eyebrow="Made for" title="Anything that isn't for everyone" />
            <p className="mt-3 max-w-md text-[18px] text-muted">If the guest list is yours to decide, keep it private.</p>
          </div>
          <ul className="mt-6 flex flex-wrap gap-2 lg:mt-0">
            {USES.map((u) => (
              <li key={u} className="rounded-full border border-line bg-surface px-4 py-2 text-[15px] font-medium">
                {u}
              </li>
            ))}
          </ul>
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
        <section aria-labelledby="cta-h" className="relative mx-5 overflow-hidden rounded-[28px] bg-feature px-6 py-12 text-center text-white md:mx-0 md:py-16">
          <span aria-hidden className="fh-float-slow absolute -left-20 -top-24 size-72 rounded-full bg-feature-2" />
          <span aria-hidden className="fh-float absolute -bottom-10 right-10 size-24 rounded-full bg-spark/90" />
          <div className="relative mx-auto max-w-xl">
            <h2 id="cta-h" className="text-3xl font-medium leading-tight font-display-hero md:text-5xl">
              Your guest list, your rules.
            </h2>
            <p className="mt-3 text-feature-muted">Set up a private event in a few minutes and share the link when you&apos;re ready.</p>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild variant="onDark" size="lg" className="fh-shine">
                <Link href={START}>
                  <Zap className="size-5" aria-hidden /> Create a private event
                </Link>
              </Button>
              <Button asChild size="lg" className="bg-feature-3 text-white hover:bg-feature-2">
                <Link href="/for-hosts">Listing publicly instead?</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>
    </AppChrome>
  );
}

function SectionHead({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) {
  return (
    <div>
      <p className="text-xs font-semibold text-brand">{eyebrow}</p>
      <h2 id={id} className="mt-2 font-display text-3xl font-medium leading-tight md:text-[40px]">
        {title}
      </h2>
    </div>
  );
}
