import Link from "next/link";
import { Wordmark } from "@/components/ui/logo";
import { POLICIES, policyHref } from "@/lib/legal";
import { COMPANY } from "@/lib/utils";

/** Header and footer while the site is in coming-soon mode (lib/site-mode.ts). Reads no data. */
export function ComingSoonShell({ children }: { children: React.ReactNode }) {
  const link = "text-sm text-feature-muted transition-colors hover:text-white";
  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-5 md:px-8">
          <Link href="/" aria-label="tonite home" className="text-brand">
            <Wordmark className="h-[34px]" />
          </Link>
          <Link href="/contact" className="rounded-full border border-line-strong px-4 py-2 text-sm font-semibold hover:border-ink/30">
            Contact us
          </Link>
        </div>
      </header>
      <div className="min-h-[70dvh]">{children}</div>
      <footer className="bg-feature text-white">
        <div className="mx-auto max-w-[1120px] px-5 py-12 md:px-8">
          <div className="grid gap-10 md:grid-cols-[1.2fr_2fr]">
            <div>
              <Wordmark className="h-10 text-spark" />
              <p className="mt-4 max-w-[34ch] text-sm leading-relaxed text-feature-muted">
                Events, workshops, festivals and things to do in Nagpur. Launching soon.
              </p>
            </div>
            <div className="grid gap-8 sm:grid-cols-2">
              <nav aria-label="Policies">
                <p className="mb-3 text-xs font-semibold text-spark">Policies</p>
                <ul className="flex flex-col gap-2.5">
                  {POLICIES.map((p) => (
                    <li key={p.slug}>
                      <Link href={policyHref(p.slug)} className={link}>
                        {p.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
              <div>
                <p className="mb-3 text-xs font-semibold text-spark">Get in touch</p>
                <ul className="flex flex-col gap-2.5">
                  <li>
                    <Link href="/contact" className={link}>
                      Contact us
                    </Link>
                  </li>
                  <li>
                    <Link href="/legal" className={link}>
                      Help & grievances
                    </Link>
                  </li>
                  <li>
                    <a href={`mailto:${COMPANY.email}`} className={link}>
                      {COMPANY.email}
                    </a>
                  </li>
                  <li>
                    <a href={`tel:${COMPANY.phone.replace(/\s/g, "")}`} className={link}>
                      {COMPANY.phone}
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <div className="mt-10 border-t border-white/12 pt-5 text-xs text-feature-muted">
            © {new Date().getFullYear()} {COMPANY.legalName} · {COMPANY.address ?? `${COMPANY.city}, ${COMPANY.state}, India`}
          </div>
        </div>
      </footer>
    </>
  );
}
