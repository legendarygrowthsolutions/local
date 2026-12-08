import Link from "next/link";
import { ExternalLink, FileText } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { adminClaims, type ClaimTab } from "@/services/claims";
import { AdminPage, Tabs } from "@/components/admin/page-bits";
import { EmptyState } from "@/components/ui/states";
import { formatDate, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ClaimActions } from "./claim-actions";

export const metadata = { title: "Business claims" };

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Documents to check", cls: "bg-warn-tint text-warn" },
  verified: { label: "Code verified", cls: "bg-[#e7f0fb] text-[#1f4e8c]" },
  approved: { label: "Approved", cls: "bg-free-tint text-free" },
  rejected: { label: "Rejected", cls: "bg-danger-tint text-danger" },
};

export default async function ClaimsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const tab = (["open", "approved", "rejected"].includes(sp.tab ?? "") ? sp.tab : "open") as ClaimTab;
  const { items, openCount } = await adminClaims(tab);
  return (
    <AdminPage
      title="Business claims"
      sub="People taking over imported businesses. OTP claims to a listed mobile approve themselves unless the brand has more than 3 locations or another claim is open."
      wide
      action={
        <Tabs
          active={tab}
          tabs={[
            { id: "open", label: `Waiting${openCount ? ` (${openCount})` : ""}`, href: "/admin/claims?tab=open" },
            { id: "approved", label: "Approved", href: "/admin/claims?tab=approved" },
            { id: "rejected", label: "Rejected", href: "/admin/claims?tab=rejected" },
          ]}
        />
      }
    >
      {items.length === 0 ? (
        <EmptyState title="Nothing here" body={tab === "open" ? "New claims that need a decision show up here." : "No claims yet."} />
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((c) => {
            const s = STATUS[c.status];
            return (
              <li key={c.id} className="flex flex-col gap-4 rounded-2xl border border-[#e6e6e1] bg-surface p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h2 className="flex flex-wrap items-center gap-2 font-display text-xl font-bold">
                      {c.brand?.name ?? "Deleted brand"}
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", s.cls)}>{s.label}</span>
                      {c.competing > 0 && <span className="rounded-full bg-danger-tint px-2.5 py-0.5 text-xs font-bold text-danger">{c.competing} other open claim{c.competing === 1 ? "" : "s"}</span>}
                    </h2>
                    <p className="text-[13px] text-muted">
                      {c.user ? `${c.user.name ?? "No name"} · +91 ${c.user.phone}` : "Unknown user"} · {c.method === "otp" ? `OTP to ${c.phoneUsed}` : "Documents"} · {formatDate(fromISO(c.createdAt).ymd)}
                    </p>
                    {c.brand && (
                      <p className="flex flex-wrap gap-3 text-[13px]">
                        <Link href={`/admin/places?brand=${c.brand.slug}`} className="font-semibold text-brand hover:underline">
                          Places of this brand
                        </Link>
                        <Link href={`/claim/${c.brand.slug}`} target="_blank" className="inline-flex items-center gap-1 font-semibold text-muted hover:underline">
                          Claim page <ExternalLink className="size-3" />
                        </Link>
                      </p>
                    )}
                  </div>
                  {(c.status === "pending" || c.status === "verified") && <ClaimActions id={c.id} brandName={c.brand?.name ?? ""} />}
                </div>
                {c.notes && <p className="rounded-xl bg-field px-3 py-2 text-[13px]">{c.notes}</p>}
                {c.message && (
                  <p className="text-[13px]">
                    <b>Their note:</b> {c.message}
                  </p>
                )}
                {c.documents.length > 0 && (
                  <ul className="flex flex-wrap gap-2">
                    {c.documents.map((d) => (
                      <li key={d.mediaId}>
                        <a href={`/api/documents/${d.mediaId}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-[13px] font-semibold hover:border-brand">
                          <FileText className="size-4 text-brand" /> {d.label} · <span className="max-w-[14rem] truncate font-normal text-muted">{d.fileName}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                <details className="text-[13px]">
                  <summary className="cursor-pointer font-semibold">
                    {c.places.length} location{c.places.length === 1 ? "" : "s"}
                  </summary>
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {c.places.map((p) => (
                      <li key={p.id} className={cn("flex flex-wrap gap-x-3 px-3 py-2", p.picked && "bg-tint")}>
                        <b>{p.name}</b>
                        <span className="text-muted">{[p.address, p.city].filter(Boolean).join(", ")}</span>
                        <span className="font-mono text-muted">{p.phone ?? "no phone"}</span>
                        <span className="text-muted">{p.status}</span>
                        {p.picked && <span className="font-semibold text-brand">picked</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </AdminPage>
  );
}
