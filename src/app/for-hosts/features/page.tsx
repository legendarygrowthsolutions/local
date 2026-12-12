import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BadgePercent,
  BarChart3,
  CalendarRange,
  ChevronRight,
  FileCheck2,
  Lock,
  Mail,
  Megaphone,
  PartyPopper,
  ScanLine,
  Smartphone,
  Ticket,
  ClipboardList,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { abs, breadcrumbs, JsonLd } from "@/lib/seo";
import { COMPANY, SITE_NAME } from "@/lib/utils";
import { HOST_FEATURE_COUNT, HOST_FEATURE_GROUPS } from "@/lib/host-features";
import { AppChrome } from "@/components/layout/app-chrome";
import { Button } from "@/components/ui/button";
import "../for-hosts.css";

const PATH = "/for-hosts/features";
const TITLE = "Event ticketing & court booking features for hosts";
const DESCRIPTION = `All ${HOST_FEATURE_COUNT} features for event organisers and sports venues: ticketing, court booking, QR check-in, festival wallets, staff app, discounts, reports and payouts.`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: abs(PATH) },
  // Setting openGraph replaces the root layout's, so the shared fields are repeated here.
  openGraph: { title: TITLE, description: DESCRIPTION, url: abs(PATH), siteName: SITE_NAME, locale: "en_IN", type: "website" },
};

const ICONS: Record<string, LucideIcon> = {
  "getting-started": FileCheck2,
  "event-listings": Ticket,
  "court-booking": CalendarRange,
  "private-events": Lock,
  "festival-tools": PartyPopper,
  "staff-app": Smartphone,
  "booking-management": ClipboardList,
  "check-in": ScanLine,
  "payments-payouts": Wallet,
  discounts: BadgePercent,
  reports: BarChart3,
  team: Users,
  promotion: Megaphone,
};

const ALL_FEATURES = HOST_FEATURE_GROUPS.flatMap((g) => g.features);

const CONTACT_HREF = `mailto:${COMPANY.email}?subject=${encodeURIComponent(`Custom solution for my events or venue on ${SITE_NAME}`)}`;

export default function HostFeatures() {
  return (
    <AppChrome>
      <JsonLd
        data={[
          breadcrumbs([
            { name: "Host with us", path: "/for-hosts" },
            { name: "Features", path: PATH },
          ]),
          {
            "@context": "https://schema.org",
            "@type": "ItemList",
            name: TITLE,
            description: DESCRIPTION,
            url: abs(PATH),
            numberOfItems: HOST_FEATURE_COUNT,
            itemListElement: ALL_FEATURES.map((f, i) => ({ "@type": "ListItem", position: i + 1, name: f.title, description: f.body })),
          },
        ]}
      />
      <main className="mx-auto flex max-w-[1280px] flex-col gap-14 pb-10 md:gap-20 md:px-8 md:pt-8">
        {/* Hero */}
        <section className="relative overflow-hidden bg-feature px-5 pb-10 pt-8 text-white md:rounded-[32px] md:px-12 md:py-14">
          <span aria-hidden className="fh-float-slow absolute -right-28 -top-28 size-[440px] rounded-full bg-feature-2" />
          <span aria-hidden className="fh-float absolute right-[30%] top-10 size-16 rounded-full bg-spark/90 max-lg:hidden" />
          <div className="relative max-w-3xl">
            <nav aria-label="Breadcrumb" className="fh-rise">
              <ol className="flex items-center gap-1.5 text-sm text-feature-muted">
                <li>
                  <Link href="/for-hosts" className="hover:text-white">
                    Host with us
                  </Link>
                </li>
                <li aria-hidden>
                  <ChevronRight className="size-4" />
                </li>
                <li aria-current="page" className="font-semibold text-white">
                  Features
                </li>
              </ol>
            </nav>
            <h1 style={{ ["--i" as string]: 1 }} className="fh-rise mt-5 font-display text-[38px] font-bold leading-[1.04] md:text-6xl">
              Every feature for event organisers and sports{" "}
              <span className="whitespace-nowrap">
                venues<span className="fh-dot text-spark">.</span>
              </span>
            </h1>
            <p style={{ ["--i" as string]: 2 }} className="fh-rise mt-5 max-w-2xl text-lg text-feature-muted">
              {HOST_FEATURE_COUNT} features across {HOST_FEATURE_GROUPS.length} areas: event ticketing, court slot booking, QR check-in, festival wallets, a staff
              app, discounts, reports and weekly payouts. Free to list on {SITE_NAME}
            </p>
            <div style={{ ["--i" as string]: 3 }} className="fh-rise mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild variant="onDark" size="lg">
                <Link href="/host/apply">
                  Start hosting, it&apos;s free <ArrowRight className="fh-arrow size-5" aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" className="bg-feature-3 hover:bg-feature-2">
                <a href={CONTACT_HREF}>Contact us</a>
              </Button>
            </div>
          </div>
        </section>

        {/* Jump links */}
        <nav aria-labelledby="areas-h" className="px-5 md:px-0">
          <h2 id="areas-h" className="text-xs font-bold uppercase tracking-[0.12em] text-brand">
            Browse features by area
          </h2>
          <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {HOST_FEATURE_GROUPS.map((g) => {
              const Icon = ICONS[g.id] ?? Ticket;
              return (
                <li key={g.id}>
                  <a href={`#${g.id}`} className="fh-card flex h-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5">
                    <span className="fh-icon grid size-10 flex-none place-items-center rounded-xl bg-tint text-brand">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold leading-tight">{g.label}</span>
                      <span className="block text-xs text-muted">{g.features.length} features</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Feature groups */}
        {HOST_FEATURE_GROUPS.map((g, i) => {
          const Icon = ICONS[g.id] ?? Ticket;
          return (
            <section key={g.id} id={g.id} aria-labelledby={`${g.id}-h`} className="scroll-mt-24 px-5 md:px-0 lg:grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-14">
              <div className="lg:sticky lg:top-28 lg:self-start">
                <span className="grid size-12 place-items-center rounded-2xl bg-tint text-brand">
                  <Icon className="size-6" aria-hidden />
                </span>
                <p className="mt-4 text-xs font-bold uppercase tracking-[0.12em] text-brand">
                  {String(i + 1).padStart(2, "0")} · {g.features.length} features
                </p>
                <h2 id={`${g.id}-h`} className="mt-2 font-display text-3xl font-bold leading-tight md:text-[36px]">
                  {g.title}
                </h2>
                <p className="mt-3 max-w-md text-[17px] text-muted">{g.lede}</p>
              </div>
              <ul className="mt-6 grid gap-x-8 sm:grid-cols-2 lg:mt-0">
                {g.features.map((f) => (
                  <li key={f.title} className="border-t border-line py-4">
                    <h3 className="font-semibold">{f.title}</h3>
                    <p className="mt-1 text-[15px] text-muted">{f.body}</p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        {/* Closing CTA */}
        <section aria-labelledby="custom-h" className="relative mx-5 overflow-hidden rounded-[28px] bg-feature px-6 py-12 text-center text-white md:mx-0 md:py-16">
          <span aria-hidden className="fh-float-slow absolute -left-20 -top-24 size-72 rounded-full bg-feature-2" />
          <span aria-hidden className="fh-float absolute -bottom-10 right-10 size-24 rounded-full bg-spark/90" />
          <div className="relative mx-auto max-w-xl">
            <h2 id="custom-h" className="font-display text-3xl font-bold leading-tight md:text-5xl">
              Looking for a custom solution?
            </h2>
            <p className="mt-3 text-feature-muted">
              Running something that doesn&apos;t fit the list, like a large festival, a league or a chain of venues? Tell us what you need and we&apos;ll work it out
              with you.
            </p>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild variant="onDark" size="lg" className="fh-shine">
                <a href={CONTACT_HREF}>
                  <Mail className="size-5" aria-hidden /> Contact us
                </a>
              </Button>
              <Button asChild size="lg" className="bg-feature-3 hover:bg-feature-2">
                <Link href="/for-hosts">How hosting works</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>
    </AppChrome>
  );
}
