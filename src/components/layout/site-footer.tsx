import Link from "next/link";
import type { Category, City } from "@/contracts";
import { Wordmark } from "@/components/ui/logo";
import { FooterSpotlight } from "./footer-spotlight";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { COMPANY, SITE_TAGLINE } from "@/lib/utils";

/**
 * Desktop footer (phones have the tab bar). A plum panel in both themes: brand on the left, then the
 * city × category links that matter for internal linking (PLAN §5 SEO), hosts, and help.
 */
export function SiteFooter({ cities, categories }: { cities: City[]; categories: Category[]; current?: string }) {
  const top = categories.filter((c) => c.parentId === null);
  const link = "block py-1.5 text-sm text-feature-muted transition-colors hover:text-white";
  const heading = "mb-2 text-xs font-semibold text-spark";
  return (
    <footer className="relative mt-20 overflow-hidden bg-feature text-white max-md:hidden">
      <FooterSpotlight />
      <div className="relative mx-auto max-w-[1280px] px-8">
        <div className="grid gap-x-10 gap-y-10 py-14 lg:grid-cols-[minmax(240px,1.1fr)_2.2fr]">
          <div>
            <Wordmark className="h-11 text-spark" />
            <p className="mt-4 font-display-hero text-[28px] italic leading-tight text-cream">{SITE_TAGLINE}</p>
            <p className="mt-3 max-w-[30ch] text-sm leading-relaxed text-feature-muted">Local plans, local people. Find something to do nearby, or open your doors and host.</p>
          </div>

          <div className="grid grid-cols-2 gap-x-10 gap-y-8 lg:grid-cols-4">
            {cities.map((c) => (
              <nav key={c.id} aria-label={`Things to do in ${c.name}`} className={cities.length === 1 ? "col-span-2" : undefined}>
                <p className={heading}>{c.name}</p>
                <ul className={cities.length === 1 ? "columns-2 gap-x-10" : undefined}>
                  {top.map((cat) => (
                    <li key={cat.id} className="break-inside-avoid">
                      <Link href={`/${c.slug}/${cat.slug}`} className={link}>
                        {cat.name} in {c.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
            <nav aria-label="For hosts">
              <p className={heading}>Hosts</p>
              <Link href="/for-hosts" className={link}>
                Host with us
              </Link>
              <Link href="/for-hosts/features" className={link}>
                Features for hosts
              </Link>
              <Link href="/legal/host-terms" className={link}>
                Terms for hosts
              </Link>
              <Link href="/private-events" className={link}>
                Private events
              </Link>
            </nav>
            <nav aria-label="Help and policies">
              <p className={heading}>Help</p>
              <Link href="/legal" className={link}>
                Help
              </Link>
              <Link href="/blog" className={link}>
                Blog
              </Link>
              <Link href="/contact" className={link}>
                Contact us
              </Link>
              <Link href="/mr-stubb" className={link}>
                Meet Mr Stubb
              </Link>
              <Link href="/legal/refunds" className={link}>
                Refunds
              </Link>
              <Link href="/legal/terms" className={link}>
                Terms
              </Link>
              <Link href="/legal/privacy" className={link}>
                Privacy
              </Link>
              <Link href="/legal/delivery" className={link}>
                Ticket delivery
              </Link>
            </nav>
          </div>
        </div>

        <div className="flex items-center justify-between gap-6 border-t border-white/12 py-5">
          <p className="text-xs text-feature-muted">
            © {new Date().getFullYear()} {COMPANY.legalName}
          </p>
          <ThemeToggle withLabel className="h-9 px-3 text-[13px] text-feature-muted hover:bg-white/10 hover:text-white" />
        </div>
      </div>
    </footer>
  );
}
