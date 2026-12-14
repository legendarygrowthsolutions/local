import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AppChrome } from "@/components/layout/app-chrome";
import { PolicySections } from "@/components/legal/policy-doc";
import { LegacyHashRedirect } from "@/components/legal/legacy-hash";
import { FSQ_ATTRIBUTION } from "@/contracts/place";
import { POLICIES, policyHref, type PolicySection } from "@/lib/legal";
import { COMPANY as C, SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Help & policies",
  description: `Help, terms of use, refunds, privacy, ticket delivery and grievance contact for ${SITE_NAME}.`,
  alternates: { canonical: "/legal" },
};

const MAIL = `[${C.email}](mailto:${C.email})`;
const officer = C.grievanceOfficer ? `${C.grievanceOfficer.name}, ${C.grievanceOfficer.designation}` : "Grievance Officer";

const HELP: PolicySection[] = [
  {
    id: "help",
    title: "Help & support",
    blocks: [
      {
        list: [
          "Your tickets are under Bookings. Open one to see its QR code, get directions, move it to another date (where allowed) or cancel it.",
          "Show the QR code at the entry. The host scans it, or types in the booking code printed below it. At tap-card events, collect your card at the box office.",
          `Something wrong with a booking, a payment or a refund? Write to ${MAIL} or call ${C.phone} with your booking code. We reply within two working days.`,
          "Hosts can manage listings, bookings, check-in, staff and payouts from the host console.",
          "Anything else: use our [contact form](/contact).",
        ],
      },
    ],
  },
];

const AFTER: PolicySection[] = [
  {
    id: "grievance",
    title: "Grievance officer",
    blocks: [
      {
        p: [
          "For complaints about a booking, a refund, content on the site, or the use of your personal data, contact our grievance officer, as required by the Consumer Protection (E-Commerce) Rules, 2020, the Information Technology Rules, 2021 and the Digital Personal Data Protection Act, 2023:",
        ],
        list: [officer, `${C.legalName}${C.address ? `, ${C.address}` : `, ${C.city}, ${C.state}, India`}`, `Email: ${MAIL}`, `Phone: [${C.phone}](tel:${C.phone.replace(/\s/g, "")})`],
      },
      {
        p: ["We acknowledge complaints within 24 hours and resolve them within 15 days of receiving them."],
      },
    ],
  },
  {
    id: "company",
    title: "Who we are",
    blocks: [
      {
        list: [
          `${SITE_NAME} is operated by ${C.legalName}, a limited liability partnership registered in India.`,
          C.address ? `Registered office: ${C.address}` : `Based in ${C.city}, ${C.state}, India.`,
          ...(C.llpin ? [`LLPIN: ${C.llpin}`] : []),
          ...(C.gstin ? [`GSTIN: ${C.gstin}`] : []),
          `Customer care: ${MAIL}, [${C.phone}](tel:${C.phone.replace(/\s/g, "")})`,
        ],
      },
    ],
  },
  {
    id: "credits",
    title: "Data credits",
    blocks: [{ p: [FSQ_ATTRIBUTION] }],
  },
];

export default function LegalPage() {
  return (
    <AppChrome>
      <LegacyHashRedirect />
      <main className="mx-auto flex max-w-2xl flex-col gap-10 px-5 py-8 md:py-14">
        <div>
          <h1 className="font-display text-[32px] font-medium leading-tight">Help & policies</h1>
          <p className="mt-1 text-sm text-muted">
            {C.legalName} · {C.city}, {C.state}
          </p>
          <p className="mt-2 text-sm text-muted">
            Can&apos;t find what you need?{" "}
            <Link href="/contact" className="font-semibold text-ink underline underline-offset-2">
              Contact us
            </Link>
          </p>
        </div>
        <PolicySections sections={HELP} />
        <section aria-labelledby="policies-title">
          <h2 id="policies-title" className="font-display text-[26px] font-medium leading-tight">
            Policies
          </h2>
          <ul className="mt-3 overflow-hidden rounded-[20px] border border-line bg-surface">
            {POLICIES.map((p) => (
              <li key={p.slug} id={p.slug} className="scroll-mt-8 border-b border-line last:border-0">
                <Link href={policyHref(p.slug)} className="flex min-h-[64px] items-center gap-3 px-4 py-3 hover:bg-tint/40">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{p.title}</span>
                    <span className="block text-[13px] text-muted">{p.blurb}</span>
                  </span>
                  <ChevronRight className="size-5 flex-none text-subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <PolicySections sections={AFTER} />
      </main>
    </AppChrome>
  );
}
