/**
 * The policy pages under /legal. Text in a policy may carry links as `[label](/path)`; the
 * renderer (`components/legal/policy-doc.tsx`) turns them into real links.
 */

export type PolicyBlock = { h?: string; p?: string[]; list?: string[] };
export type PolicySection = { id: string; title: string; blocks: PolicyBlock[] };

export type PolicySlug = "terms" | "host-terms" | "refunds" | "privacy" | "delivery";

export const POLICIES: { slug: PolicySlug; title: string; blurb: string; updated: string }[] = [
  { slug: "terms", title: "Terms of use", blurb: "The rules for using tonite and booking through it.", updated: "14 December 2026" },
  { slug: "refunds", title: "Cancellation & refund policy", blurb: "When you can cancel, what comes back and how fast.", updated: "14 December 2026" },
  { slug: "privacy", title: "Privacy policy", blurb: "What we collect, why, who sees it and your rights.", updated: "19 December 2026" },
  { slug: "delivery", title: "Ticket delivery policy", blurb: "How and when you get your tickets.", updated: "14 December 2026" },
  { slug: "host-terms", title: "Terms for hosts", blurb: "For organisers and venues who list on tonite.", updated: "14 December 2026" },
];

export const policyHref = (slug: PolicySlug) => `/legal/${slug}`;
export const policyOf = (slug: PolicySlug) => POLICIES.find((p) => p.slug === slug)!;
