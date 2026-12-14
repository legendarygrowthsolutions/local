import { requireAdminPage } from "@/lib/guards";
import Link from "next/link";
import { ADMIN_PAGE_SIZE, HOST_TYPES, listApplications, type HostTab } from "@/services/admin";
import { AdminPage, Pager, Tabs, filterSelect } from "@/components/admin/page-bits";
import { FilterBar } from "@/components/admin/filter-bar";
import { Select } from "@/components/ui/select";
import { HostDetail } from "@/components/admin/host-detail";
import { EmptyState } from "@/components/ui/states";
import { cn } from "@/lib/utils";

export const metadata = { title: "Host applications" };

const TYPE: Record<string, string> = {
  organiser: "Events",
  venue: "Sports venue",
  instructor: "Workshops",
  community: "Community",
};

type Params = {
  tab?: string;
  id?: string;
  q?: string;
  city?: string;
  type?: string;
  page?: string;
};

export default async function HostsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const tab = (["pending", "changes", "approved", "rejected", "kyc"].includes(sp.tab ?? "") ? sp.tab : "pending") as HostTab;
  const type = (HOST_TYPES as readonly string[]).includes(sp.type ?? "") ? sp.type : undefined;
  const { counts, matches, items, total, page, pages, cities } = await listApplications(tab, {
    q: sp.q,
    cityId: sp.city || undefined,
    type,
    page: Number(sp.page),
    focusId: sp.id,
  });
  const selected = items.find((h) => h.id === sp.id) ?? items[0];
  const filtered = !!(sp.q || sp.city || type);
  // While a search is on, each tab shows how many hosts match there, so a miss here points at the tab that has it.
  const found = filtered ? matches : counts;
  // Links keep the search and filters. Changing tab or page drops the open row; changing tab also goes back to page 1.
  const href = (p: { tab?: string; id?: string; page?: number }) => {
    const q = new URLSearchParams({ tab: p.tab ?? tab });
    if (sp.q) q.set("q", sp.q);
    if (sp.city) q.set("city", sp.city);
    if (type) q.set("type", type);
    const n = p.tab ? 1 : (p.page ?? page);
    if (n > 1) q.set("page", String(n));
    if (p.id) q.set("id", p.id);
    return `/admin/hosts?${q}`;
  };
  const pill = (h: (typeof items)[number]) => {
    if (h.status !== "pending") return null;
    const docsMissing = h.wantsPaid && !(["pan", "bank"] as const).every((k) => h.documents.some((d) => d.kind === k));
    if (docsMissing) return { label: "Docs missing", cls: "bg-urgent-tint text-urgent" };
    if (h.kycStatus === "verified") return { label: "KYC done", cls: "bg-tint text-brand-ink" };
    return { label: "New", cls: "bg-warn-tint text-warn" };
  };
  return (
    <AdminPage
      title="Host applications"
      sub="Approve hosts before they can publish listings."
      wide
      action={
        <Tabs
          active={tab}
          allCounts={filtered}
          tabs={[
            {
              id: "pending",
              label: "Pending",
              count: found.pending,
              href: href({ tab: "pending" }),
            },
            {
              id: "kyc",
              label: "KYC to verify",
              count: found.kyc,
              href: href({ tab: "kyc" }),
            },
            {
              id: "changes",
              label: "Changes requested",
              count: found.changes,
              href: href({ tab: "changes" }),
            },
            {
              id: "approved",
              label: "Approved",
              count: found.approved,
              href: href({ tab: "approved" }),
            },
            {
              id: "rejected",
              label: "Rejected",
              count: found.rejected,
              href: href({ tab: "rejected" }),
            },
          ]}
        />
      }
    >
      <FilterBar action="/admin/hosts" q={sp.q} placeholder="Brand, owner name or phone" keep={{ tab }} filtered={filtered}>
        <Select name="city" defaultValue={sp.city ?? ""} className={filterSelect} aria-label="City">
          <option value="">All cities</option>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select name="type" defaultValue={type ?? ""} className={filterSelect} aria-label="Host type">
          <option value="">All host types</option>
          {HOST_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE[t]}
            </option>
          ))}
        </Select>
      </FilterBar>
      {items.length === 0 ? (
        <EmptyState
          title={filtered ? "No hosts match" : "Nothing in this queue"}
          body={filtered ? (Object.values(matches).some((n) => n > 0) ? "Nothing in this tab. The numbers on the other tabs show where the matches are." : "Try a different search or fewer filters.") : "New applications will show up here."}
        />
      ) : (
        <div className="flex flex-wrap items-start gap-5">
          <div className={cn("flex min-w-0 flex-[1_1_340px] flex-col gap-2", sp.id && "max-lg:hidden")}>
            <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
              {items.map((h) => {
                const p = pill(h);
                return (
                  <li key={h.id} className="border-b border-line last:border-0">
                    <Link href={href({ id: h.id })} scroll={false} className={cn("flex items-center gap-3 p-3.5 text-sm transition-colors", h.id === selected?.id ? "bg-tint shadow-[inset_4px_0_0_var(--color-brand)]" : "hover:bg-field/60")}>
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-tone-0 text-xs font-semibold text-brand-ink" aria-hidden>
                        {h.brandName[0]}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <b className="truncate">{h.brandName}</b>
                        <span className="truncate text-xs text-muted">
                          {TYPE[h.type]} · {h.cityName} · {ago(h.submittedAt)}
                        </span>
                      </span>
                      {p && <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", p.cls)}>{p.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <Pager className="px-1" page={page} pages={pages} total={total} size={ADMIN_PAGE_SIZE} href={(n) => href({ page: n })} />
          </div>
          {selected && (
            <div className={cn("min-w-0 flex-[1.4_1_420px]", !sp.id && "max-lg:hidden")}>
              <Link href={href({})} className="mb-3 inline-block text-sm font-medium text-muted lg:hidden">
                ← All applications
              </Link>
              <HostDetail key={selected.id + selected.status + selected.kycStatus} host={{ ...selected, typeLabel: TYPE[selected.type] }} />
            </div>
          )}
        </div>
      )}
    </AdminPage>
  );
}

function ago(iso: string, now = Date.now()) {
  const h = Math.max(0, Math.round((now - new Date(iso).getTime()) / 3_600_000));
  if (h < 1) return "just now";
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
