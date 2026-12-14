import type { Metadata } from "next";
import { SITE_NAME } from "@/lib/utils";
import { AppChrome } from "@/components/layout/app-chrome";
import { ContactForm } from "@/components/contact/contact-form";

export const metadata: Metadata = { title: "Contact us", description: `Questions, feedback or partnerships: get in touch with the ${SITE_NAME} team.` };

export default function ContactPage() {
  return (
    <AppChrome>
      <main className="mx-auto flex max-w-xl flex-col gap-8 px-5 py-8 md:py-14">
        <div>
          <h1 className="font-display text-[32px] font-medium leading-tight">Contact us</h1>
          <p className="mt-1 text-[15px] text-muted">Questions, feedback or want to work with us? Send a note and we&apos;ll get back to you.</p>
        </div>
        <ContactForm />
      </main>
    </AppChrome>
  );
}
