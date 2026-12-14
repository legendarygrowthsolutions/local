import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { AppChrome } from "@/components/layout/app-chrome";
import { POLICIES, policyHref, policyOf, type PolicySection, type PolicySlug } from "@/lib/legal";
import { COMPANY } from "@/lib/utils";

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const linkClass = "font-semibold text-ink underline underline-offset-2";

/** Policy text with `[label](/path)` links. Internal paths use next/link; mailto and tel stay plain anchors. */
export function PolicyText({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    out.push(text.slice(last, m.index));
    const [, label, href] = m;
    out.push(
      href.startsWith("/") ? (
        <Link key={m.index} href={href} className={linkClass}>
          {label}
        </Link>
      ) : (
        <a key={m.index} href={href} className={linkClass}>
          {label}
        </a>
      ),
    );
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out.map((n, i) => (typeof n === "string" ? <Fragment key={`t${i}`}>{n}</Fragment> : n))}</>;
}

export function PolicySections({ sections }: { sections: PolicySection[] }) {
  return sections.map((s) => (
    <section key={s.id} id={s.id} className="scroll-mt-8">
      <h2 className="font-display text-[26px] font-medium leading-tight">{s.title}</h2>
      <div className="mt-3 flex flex-col gap-5 text-[15px] leading-relaxed text-ink-2">
        {s.blocks.map((b, i) => (
          <div key={i} className="flex flex-col gap-2">
            {b.h && <h3 className="font-semibold text-ink">{b.h}</h3>}
            {b.p?.map((p) => (
              <p key={p}>
                <PolicyText text={p} />
              </p>
            ))}
            {b.list && (
              <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-subtle">
                {b.list.map((li) => (
                  <li key={li}>
                    <PolicyText text={li} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  ));
}

/** One policy page: title, date, contents, the sections, then links to the other policies. */
export async function PolicyDoc({ slug, intro, notice, sections }: { slug: PolicySlug; intro: string; notice?: ReactNode; sections: PolicySection[] }) {
  const policy = policyOf(slug);
  const others = POLICIES.filter((p) => p.slug !== slug);
  return (
    <AppChrome>
      <main className="mx-auto flex max-w-2xl flex-col gap-10 px-5 py-8 md:py-14">
        <div>
          <nav aria-label="Breadcrumb" className="text-sm text-muted">
            <Link href="/legal" className="hover:text-ink hover:underline">
              Help & policies
            </Link>
          </nav>
          <h1 className="mt-2 font-display text-[32px] font-medium leading-tight">{policy.title}</h1>
          <p className="mt-1 text-sm text-muted">
            {COMPANY.legalName} · Last updated {policy.updated}
          </p>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
            <PolicyText text={intro} />
          </p>
          {sections.length > 3 && (
            <nav aria-label="On this page" className="mt-5 rounded-2xl border border-line bg-surface px-4 py-3">
              <p className="text-xs font-semibold text-muted">On this page</p>
              <ol className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {sections.map((s, i) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} className="flex gap-2 py-0.5 hover:underline">
                      <span className="w-5 flex-none text-right text-subtle tabular-nums">{i + 1}.</span>
                      <span>{s.title}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
        </div>
        {notice}
        <PolicySections sections={sections} />
        <aside aria-labelledby="other-policies" className="border-t border-line pt-8">
          <h2 id="other-policies" className="text-sm font-semibold text-muted">
            Other policies
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {others.map((p) => (
              <li key={p.slug}>
                <Link href={policyHref(p.slug)} className="block rounded-full border border-line-strong px-3 py-1.5 text-sm font-semibold hover:border-ink/30">
                  {p.title}
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-muted">
            Questions about this policy? Write to{" "}
            <a href={`mailto:${COMPANY.email}`} className={linkClass}>
              {COMPANY.email}
            </a>{" "}
            or see our{" "}
            <Link href="/legal#grievance" className={linkClass}>
              grievance officer
            </Link>
            .
          </p>
        </aside>
      </main>
    </AppChrome>
  );
}

/** Shown on payment-related policies while the gateway is in test mode. */
export function TestPaymentsNotice() {
  return <p className="rounded-xl bg-warn-tint px-4 py-3 text-sm text-warn">Payments are in test mode right now: no real money is charged or refunded.</p>;
}
