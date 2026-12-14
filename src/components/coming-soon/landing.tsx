import Link from "next/link";
import { CalendarHeart, Megaphone, Ticket } from "lucide-react";
import { COMPANY, SITE_TAGLINE } from "@/lib/utils";
import { ComingSoonShell } from "./shell";

const WHAT = [
  {
    Icon: CalendarHeart,
    title: "Find something to do",
    body: "Gigs, comedy, workshops, supper clubs, festivals, meetups and sports, all in one place, by date and by area.",
  },
  {
    Icon: Ticket,
    title: "Book in seconds",
    body: "Pay securely with UPI, cards or netbanking. Your ticket arrives instantly on WhatsApp, SMS and email.",
  },
  {
    Icon: Megaphone,
    title: "Host with us",
    body: "Organisers and venues list events, sell tickets, check guests in and get paid every week.",
  },
];

/** The pre-launch front page (SITE_MODE=coming-soon). */
export function ComingSoonLanding() {
  return (
    <ComingSoonShell>
      <main>
        <section className="mx-auto max-w-[1120px] px-5 pb-14 pt-14 md:px-8 md:pb-20 md:pt-24">
          <p className="inline-flex rounded-full bg-tint px-3 py-1 text-sm font-semibold text-brand-ink">Coming soon to Nagpur</p>
          <h1 className="mt-5 max-w-[16ch] font-display text-[44px] font-medium leading-[1.05] md:text-[68px]">Nagpur&apos;s going-out guide is almost here.</h1>
          <p className="mt-5 max-w-[56ch] text-[17px] leading-relaxed text-ink-2 md:text-[19px]">
            tonite is where you&apos;ll find and book events, workshops, festivals and things to do near you, and where local organisers and venues sell their tickets.
          </p>
          <p className="mt-3 font-display-hero text-[24px] italic text-brand">{SITE_TAGLINE}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/contact" className="inline-flex h-12 items-center rounded-full bg-brand px-6 text-[15px] font-semibold text-white hover:bg-brand-hover">
              Get in touch
            </Link>
            <Link href="/legal/host-terms" className="inline-flex h-12 items-center rounded-full border border-line-strong px-6 text-[15px] font-semibold hover:border-ink/30">
              Hosting an event?
            </Link>
          </div>
        </section>

        <section aria-labelledby="what-title" className="border-t border-line">
          <div className="mx-auto max-w-[1120px] px-5 py-14 md:px-8">
            <h2 id="what-title" className="font-display text-[30px] font-medium">
              What you&apos;ll be able to do
            </h2>
            <ul className="mt-6 grid gap-4 md:grid-cols-3">
              {WHAT.map(({ Icon, title, body }) => (
                <li key={title} className="rounded-[20px] border border-line bg-surface p-5">
                  <span className="grid size-11 place-items-center rounded-full bg-tint text-brand" aria-hidden>
                    <Icon className="size-5" />
                  </span>
                  <h3 className="mt-4 text-[17px] font-semibold">{title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-ink-2">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="pricing-title" className="border-t border-line">
          <div className="mx-auto grid max-w-[1120px] gap-10 px-5 py-14 md:grid-cols-2 md:px-8">
            <div>
              <h2 id="pricing-title" className="font-display text-[30px] font-medium">
                Clear prices, fair refunds
              </h2>
              <ul className="mt-4 flex list-disc flex-col gap-2 pl-5 text-[15px] leading-relaxed text-ink-2 marker:text-subtle">
                <li>Ticket prices are set by each organiser and shown in Indian rupees.</li>
                <li>A small convenience fee, plus GST on it, is added and shown before you pay. No hidden charges.</li>
                <li>Every listing shows its cancellation policy up front. If an organiser cancels, you get everything back.</li>
              </ul>
              <p className="mt-4 text-[15px]">
                Read our{" "}
                <Link href="/legal/refunds" className="font-semibold underline underline-offset-2">
                  Cancellation & refund policy
                </Link>{" "}
                and{" "}
                <Link href="/legal/terms" className="font-semibold underline underline-offset-2">
                  Terms of use
                </Link>
                .
              </p>
            </div>
            <div className="rounded-[20px] border border-line bg-surface p-6">
              <h2 className="font-display text-[24px] font-medium">Talk to us</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Organisers, venues, partners and anyone curious: we&apos;d love to hear from you.</p>
              <dl className="mt-4 flex flex-col gap-2 text-[15px]">
                <div className="flex gap-3">
                  <dt className="w-16 flex-none text-muted">Email</dt>
                  <dd>
                    <a href={`mailto:${COMPANY.email}`} className="font-semibold underline-offset-4 hover:underline">
                      {COMPANY.email}
                    </a>
                  </dd>
                </div>
                <div className="flex gap-3">
                  <dt className="w-16 flex-none text-muted">Phone</dt>
                  <dd>
                    <a href={`tel:${COMPANY.phone.replace(/\s/g, "")}`} className="font-semibold underline-offset-4 hover:underline">
                      {COMPANY.phone}
                    </a>
                  </dd>
                </div>
                <div className="flex gap-3">
                  <dt className="w-16 flex-none text-muted">Company</dt>
                  <dd>
                    {COMPANY.legalName}, {COMPANY.address ?? `${COMPANY.city}, ${COMPANY.state}, India`}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      </main>
    </ComingSoonShell>
  );
}
