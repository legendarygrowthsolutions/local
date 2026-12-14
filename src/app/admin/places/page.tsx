import { Select } from "@/components/ui/select";
import Link from "next/link";
import { requireAdminPage } from "@/lib/guards";
import { or404 } from "@/lib/or404";
import { PlaceAdminQuerySchema } from "@/contracts";
import { PLACE_STATUSES, PLACE_TYPE_IDS, PLACE_TYPES } from "@/lib/places";
import { adminPlaces } from "@/services/places-admin";
import { AdminPage } from "@/components/admin/page-bits";
import { EmptyState } from "@/components/ui/states";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PlacesTable } from "./places-table";

export const metadata = { title: "Places" };

const sel = "h-10 rounded-xl border border-line-strong bg-surface px-3 text-sm";

export default async function PlacesAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]).filter(([, v]) => v));
  const parsed = PlaceAdminQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : {};
  const data = await or404(adminPlaces(query));
  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...query, ...patch })) if (v !== undefined && v !== "") p.set(k, String(v));
    return `/admin/places?${p.toString()}`;
  };
  return (
    <AdminPage
      title={data.brand ? `Places of ${data.brand.name}` : "Places"}
      sub="Imported and claimed locations. Fix types, hide junk, verify, edit details, move places between brands and merge duplicate brands."
      wide
    >
      <form method="get" action="/admin/places" className="flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-surface p-3">
        <input name="q" defaultValue={query.q ?? ""} placeholder="Search name or address" className={cn(sel, "min-w-[14rem] flex-1")} />
        <Select name="city" defaultValue={query.city ?? ""} className={sel} aria-label="City">
          <option value="">All cities</option>
          {data.cities.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select name="type" defaultValue={query.type ?? ""} className={sel} aria-label="Type">
          <option value="">All types</option>
          {PLACE_TYPE_IDS.map((t) => (
            <option key={t} value={t}>
              {PLACE_TYPES[t].label}
            </option>
          ))}
        </Select>
        <Select name="status" defaultValue={query.status ?? ""} className={sel} aria-label="Status">
          <option value="">Any status</option>
          {PLACE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select name="claimed" defaultValue={query.claimed ?? ""} className={sel} aria-label="Claimed">
          <option value="">Claimed or not</option>
          <option value="yes">Claimed brands</option>
          <option value="no">Unclaimed brands</option>
        </Select>
        <Select name="source" defaultValue={query.source ?? ""} className={sel} aria-label="Source">
          <option value="">Any source</option>
          <option value="fsq">Foursquare</option>
          <option value="manual">Manual</option>
          <option value="khelomore">KheloMore</option>
        </Select>
        <Select name="google" defaultValue={query.google ?? ""} className={sel} aria-label="Google id">
          <option value="">Google id: any</option>
          <option value="yes">Has Google id</option>
          <option value="no">No Google id</option>
        </Select>
        {query.brand && <input type="hidden" name="brand" value={query.brand} />}
        <button className={buttonVariants({ size: "sm" })}>Filter</button>
        <Link href="/admin/places" className={buttonVariants({ size: "sm", variant: "ghost" })}>
          Clear
        </Link>
      </form>
      {!parsed.success && <p className="text-sm text-danger">Some filters weren&apos;t valid and were ignored.</p>}
      <p className="text-sm text-muted">
        {data.total.toLocaleString("en-IN")} place{data.total === 1 ? "" : "s"}
        {data.pages > 1 && ` · page ${data.page} of ${data.pages}`}
      </p>
      {data.rows.length === 0 ? (
        <EmptyState title="No places match" body="Try fewer filters, or import places with npm run places:import." />
      ) : (
        <PlacesTable rows={data.rows} />
      )}
      {data.pages > 1 && (
        <nav className="flex justify-center gap-2" aria-label="Pages">
          {data.page > 1 && (
            <Link href={qs({ page: data.page - 1 })} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Previous
            </Link>
          )}
          {data.page < data.pages && (
            <Link href={qs({ page: data.page + 1 })} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Next
            </Link>
          )}
        </nav>
      )}
    </AdminPage>
  );
}
