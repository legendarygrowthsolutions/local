import { requireAdminPage } from "@/lib/guards";
import Link from "next/link";
import { ADMIN_PAGE_SIZE, listModeration, type ModerationShow, type ModerationTab } from "@/services/admin";
import { AdminPage, Pager, Tabs, filterSelect } from "@/components/admin/page-bits";
import { FilterBar } from "@/components/admin/filter-bar";
import { Select } from "@/components/ui/select";
import { ModerationDetail } from "@/components/admin/moderation-detail";
import { importedCopiesFor } from "@/services/sold-here";
import { whatsappConfirmationsOn } from "@/services/listing-whatsapp";
import { EmptyState } from "@/components/ui/states";
import { Cover } from "@/components/ui/cover";
import { cn } from "@/lib/utils";
import { Star } from "lucide-react";

export const metadata = { title: "Listing moderation" };

type Params = {
  tab?: string;
  id?: string;
  city?: string;
  q?: string;
  kind?: string;
  show?: string;
  page?: string;
};

export default async function ListingsModeration({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const tab = (["review", "live", "rejected"].includes(sp.tab ?? "") ? sp.tab : "review") as ModerationTab;
  const kind = sp.kind === "event" || sp.kind === "venue" ? sp.kind : undefined;
  // "Featured" only means something on Live, "Edits" only in the review queue.
  const shows: [ModerationShow, string][] = [["attention", "Checks failing"]];
  if (tab === "live") shows.push(["featured", "Featured"]);
  if (tab === "review") shows.push(["edits", "Edits to live listings"]);
  const show = shows.find(([v]) => v === sp.show)?.[0];
  const { counts, matches, items, total, page, pages, cities } = await listModeration(tab, {
    cityId: sp.city || undefined,
    q: sp.q,
    kind,
    show,
    page: Number(sp.page),
    focusId: sp.id,
  });
  const selected = items.find((x) => x.id === sp.id) ?? items[0];
  // Events that take bookings here can replace a copy the event sync imported from District or another site.
  const copies = selected?.kind === "event" ? await importedCopiesFor(selected.id) : null;
  // `copies` is null for events that don't take bookings here, which have nothing to confirm.
  const whatsapp = selected && copies ? await whatsappConfirmationsOn(selected.id) : null;
  const filtered = !!(sp.q || sp.city || kind || show);
  // While a search is on, each tab shows how many rows match there, so a miss here points at the tab that has it.
  const found = filtered && matches ? matches : counts;
  // Links keep the search and filters. Changing tab or page drops the open row; changing tab also goes back to page 1.
  const href = (p: { tab?: string; id?: string; page?: number }) => {
    const q = new URLSearchParams({ tab: p.tab ?? tab });
    if (sp.q) q.set("q", sp.q);
    if (sp.city) q.set("city", sp.city);
    if (kind) q.set("kind", kind);
    if (show && (!p.tab || p.tab === tab || show === "attention")) q.set("show", show);
    const n = p.tab ? 1 : (p.page ?? page);
    if (n > 1) q.set("page", String(n));
    if (p.id) q.set("id", p.id);
    return `/admin/listings?${q}`;
  };
  return (
    <AdminPage title="Listing moderation" sub="Every new listing is checked before it goes live. Live listings can be featured on the city home page." wide>
      <Tabs
        className="self-start"
        active={tab}
        allCounts={found !== counts}
        tabs={[
          {
            id: "review",
            label: "In review",
            count: found.review,
            href: href({ tab: "review" }),
          },
          {
            id: "live",
            label: "Live",
            count: found.live,
            href: href({ tab: "live" }),
          },
          {
            id: "rejected",
            label: "Sent back",
            count: found.rejected,
            href: href({ tab: "rejected" }),
          },
        ]}
      />
      <FilterBar action="/admin/listings" q={sp.q} placeholder="Listing, host, area or category" keep={{ tab }} filtered={filtered}>
        <Select name="city" defaultValue={sp.city ?? ""} className={filterSelect} aria-label="City">
          <option value="">All cities</option>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select name="kind" defaultValue={kind ?? ""} className={filterSelect} aria-label="Type">
          <option value="">Events and venues</option>
          <option value="event">Events</option>
          <option value="venue">Venues</option>
        </Select>
        <Select name="show" defaultValue={show ?? ""} className={filterSelect} aria-label="Show">
          <option value="">Show all</option>
          {shows.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </FilterBar>
      {items.length === 0 ? (
        <EmptyState
          title={filtered ? "No listings match" : tab === "review" ? "Review queue is clear" : "Nothing here"}
          body={
            filtered
              ? matches && found.review + found.live + found.rejected > 0
                ? "Nothing in this tab. The numbers on the other tabs show where the matches are."
                : "Try a different search or fewer filters."
              : tab === "review"
                ? "New listings and edits to live listings land here."
                : undefined
          }
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
          <div className={cn("flex flex-col gap-2 self-start", sp.id && "max-lg:hidden")}>
            <ul className="divide-y divide-line overflow-hidden rounded-[20px] border border-line bg-surface">
              {items.map((x) => (
                <li key={x.id}>
                  <Link href={href({ id: x.id })} scroll={false} className={cn("flex items-center gap-3 px-3 py-3 transition-colors", x.id === selected?.id ? "bg-tint shadow-[inset_4px_0_0_var(--color-brand)]" : "hover:bg-field/60")}>
                    <Cover media={x.media} tone={x.title.length % 4} icon={x.kind === "venue" ? "Activity" : "Ticket"} alt="" className="size-12 shrink-0 rounded-xl" sizes="48px" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate font-semibold">
                        {x.featured && <Star className="size-3.5 shrink-0 fill-brand text-brand" aria-label="Featured" />}
                        <span className="truncate">{x.title}</span>
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {x.revision && <b className="text-warn">Edit · </b>}
                        {x.hostName} · {x.cityName} · {x.templateName}
                      </span>
                    </span>
                    {tab === "review" && x.checks.some((c) => !c.ok) && <span className="size-2 shrink-0 rounded-full bg-warn" title="Some checks need attention" />}
                  </Link>
                </li>
              ))}
            </ul>
            <Pager className="px-1" page={page} pages={pages} total={total} size={ADMIN_PAGE_SIZE} href={(n) => href({ page: n })} />
          </div>
          {selected && (
            <div className={cn(!sp.id && "max-lg:hidden")}>
              <Link href={href({})} className="mb-3 inline-block text-sm font-medium text-muted lg:hidden">
                ← All listings
              </Link>
              <ModerationDetail key={selected.id + selected.status + selected.featured + (selected.revision?.submittedAt ?? "")} row={selected} copies={copies} whatsapp={whatsapp} />
            </div>
          )}
        </div>
      )}
    </AdminPage>
  );
}
