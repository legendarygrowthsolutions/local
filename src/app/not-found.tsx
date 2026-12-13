import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { SITE_NAME } from "@/lib/utils";

export const metadata: Metadata = { title: "Page not found" };

/** What a doorman might say. One is picked per request, so a second wrong turn gets a different line. */
const LINES = [
  { title: "You're not on the list.", body: "We checked twice. No page by that name got in tonight." },
  { title: "This show got cancelled.", body: "Or it never got booked. Either way, the stage here is empty." },
  { title: "Wrong door.", body: "This one opens onto the alley behind the venue. Nothing happening out here." },
  { title: "The night ended early.", body: "Whatever was on this page has packed up and gone home." },
];

export default function NotFound() {
  // eslint-disable-next-line react-hooks/purity -- a different line per visit is the point; the page is never cached
  const line = LINES[Math.floor(Math.random() * LINES.length)];
  return (
    <main className="mx-auto flex min-h-dvh max-w-[1100px] flex-col px-6 py-8 md:px-10">
      <Logo />
      <div className="flex flex-1 flex-col justify-center gap-10 py-12 md:flex-row md:items-center md:justify-between md:gap-16">
        <div className="flex max-w-lg flex-col items-start gap-5">
          <p className="text-sm font-medium text-muted">Error 404</p>
          <h1 className="font-display-hero text-[44px] leading-[1.02] md:text-[64px]">{line.title}</h1>
          <p className="text-lg text-muted">{line.body}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link href="/" className="inline-flex h-12 items-center rounded-xl bg-action px-5 font-semibold text-on-action transition-colors hover:bg-action-hover">
              See what&apos;s on tonight
            </Link>
            <Link href="/for-hosts" className="text-sm font-semibold underline decoration-line-strong underline-offset-4 hover:decoration-ink">
              Or put on a show of your own
            </Link>
          </div>
        </div>

        {/* The ticket that didn't scan. */}
        <div aria-hidden className="w-full max-w-[340px] flex-none -rotate-3 self-center rounded-[20px] border border-line bg-surface shadow-lift md:self-auto">
          <div className="flex items-baseline justify-between px-6 pt-6">
            <span className="text-xs font-medium text-muted">Admit none</span>
            <span className="text-xs font-medium text-muted">{SITE_NAME}</span>
          </div>
          <p className="px-6 pb-5 pt-1 font-display-hero text-[104px] leading-none text-brand-ink">404</p>
          <div className="flex items-center">
            <span className="-ml-3 size-6 flex-none rounded-full border border-line bg-ground" />
            <span className="flex-1 border-t-2 border-dashed border-line" />
            <span className="-mr-3 size-6 flex-none rounded-full border border-line bg-ground" />
          </div>
          <dl className="grid grid-cols-3 gap-3 px-6 py-5 text-xs">
            <div>
              <dt className="text-muted">Date</dt>
              <dd className="mt-0.5 font-semibold">Never</dd>
            </div>
            <div>
              <dt className="text-muted">Doors</dt>
              <dd className="mt-0.5 font-semibold">Closed</dd>
            </div>
            <div>
              <dt className="text-muted">Seat</dt>
              <dd className="mt-0.5 font-semibold">None</dd>
            </div>
          </dl>
        </div>
      </div>
    </main>
  );
}
