import type { Metadata } from "next";
import { Mail, MapPin, Phone } from "lucide-react";
import { COMPANY, SITE_NAME } from "@/lib/utils";
import { AppChrome } from "@/components/layout/app-chrome";
import { JoinBackdrop } from "@/components/club/backdrop";
import { ContactForm } from "@/components/contact/contact-form";

export const metadata: Metadata = { title: "Contact us", description: `Questions, feedback or partnerships: get in touch with the ${SITE_NAME} team.` };

/** Shown below the form. `href` is what a tap opens: the mail app or the dialler. */
const DIRECT = [
  { label: "Email", value: "hello@tonite.in", href: "mailto:hello@tonite.in", Icon: Mail },
  { label: "Phone", value: "+91 81608 92924", href: "tel:+918160892924", Icon: Phone },
];

export default function ContactPage() {
  return (
    <AppChrome>
      <div className="relative isolate">
        <JoinBackdrop />
        <main className="mx-auto flex max-w-xl flex-col gap-8 px-5 py-8 md:py-14">
          <div>
            <h1 className="font-display text-[32px] font-medium leading-tight">Contact us</h1>
            <p className="mt-1 text-[15px] text-muted">Questions, feedback or want to work with us? Send a note and we&apos;ll get back to you.</p>
          </div>
          <ContactForm />
          <section aria-labelledby="contact-direct" className="flex flex-col gap-2">
            <h2 id="contact-direct" className="font-display text-[22px] font-medium">
              Or reach us directly
            </h2>
            {/* Layout sits on the row, not the link, so it holds even if a browser extension rewrites the phone link. */}
            <ul className="overflow-hidden rounded-[20px] border border-line bg-surface">
              {DIRECT.map(({ label, value, href, Icon }) => (
                <li key={label} className="flex min-h-[64px] items-center gap-3 border-b border-line px-4 py-3 last:border-0">
                  <span className="grid size-10 flex-none place-items-center rounded-full bg-tint text-brand" aria-hidden>
                    <Icon className="size-5" />
                  </span>
                  <span className="w-14 flex-none text-[14px] text-muted">{label}</span>
                  <a href={href} className="ml-auto min-w-0 truncate whitespace-nowrap text-[16px] font-semibold underline-offset-4 hover:underline">
                    {value}
                  </a>
                </li>
              ))}
            </ul>
            {COMPANY.address && (
              <p className="mt-2 flex items-start gap-3 rounded-[20px] border border-line bg-surface px-4 py-3 text-[15px]">
                <span className="grid size-10 flex-none place-items-center rounded-full bg-tint text-brand" aria-hidden>
                  <MapPin className="size-5" />
                </span>
                <span className="min-w-0">
                  <b className="block">{COMPANY.legalName}</b>
                  <span className="text-muted">{COMPANY.address}</span>
                  {COMPANY.llpin && <span className="block text-sm text-muted">LLPIN {COMPANY.llpin}</span>}
                </span>
              </p>
            )}
          </section>
        </main>
      </div>
    </AppChrome>
  );
}
