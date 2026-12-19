import { requireAdminPage } from "@/lib/guards";
import Link from "next/link";
import { adminBookings } from "@/services/admin";
import { AdminPage } from "@/components/admin/page-bits";
import { BookingStatusPill } from "@/components/host/bits";
import { RefundButton } from "@/components/admin/refund-button";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { formatINR } from "@/lib/pricing";
import { formatWhen } from "@/lib/time";

export const metadata = { title: "Bookings & refunds" };

const STATUSES = [
  ["", "All statuses"],
  ["confirmed", "Confirmed"],
  ["checked_in", "Checked in"],
  ["no_show", "No-show"],
  ["requested", "Requested"],
  ["cancelled", "Cancelled"],
  ["refunded", "Refunded"],
];

export default async function AdminBookingsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; city?: string; page?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const data = await adminBookings({ q: sp.q, status: sp.status || undefined, cityId: sp.city || undefined, page: Number(sp.page ?? 1) });
  const qs = (p: number) => {
    const u = new URLSearchParams();
    if (sp.q) u.set("q", sp.q);
    if (sp.status) u.set("status", sp.status);
    if (sp.city) u.set("city", sp.city);
    u.set("page", String(p));
    return `/admin/bookings?${u}`;
  };
  return (
    <AdminPage title="Bookings & refunds" sub="Find any booking by code, phone, name or listing. Support can cancel with a full, half or no refund of the ticket value." wide>
      <form className="flex flex-wrap gap-2" action="/admin/bookings">
        <input name="q" defaultValue={sp.q} placeholder="Code, phone, name or listing" className="h-12 min-w-56 flex-1 rounded-xl border border-line-strong bg-surface px-3.5 text-[15px] outline-none focus:border-brand" />
        <Select name="status" defaultValue={sp.status ?? ""} className="w-44" aria-label="Status">
          {STATUSES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <Select name="city" defaultValue={sp.city ?? ""} className="w-44" aria-label="City">
          <option value="">All cities</option>
          {data.cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <button type="submit" className="h-12 rounded-xl bg-ink px-5 text-sm font-semibold text-surface">
          Search
        </button>
      </form>
      <p className="text-sm text-muted">
        {data.total.toLocaleString("en-IN")} {data.total === 1 ? "booking" : "bookings"} · newest first
      </p>
      {data.items.length === 0 ? (
        <EmptyState title="No bookings match" />
      ) : (
        <div className="overflow-x-auto rounded-[20px] border border-line bg-surface">
          {/* Fits ~700px without scrolling; if it must scroll, Status and Cancel stay pinned on the right. */}
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-3 font-semibold">Booking</th>
                <th className="px-3 py-3 font-semibold">Customer</th>
                <th className="px-3 py-3 font-semibold">Booked</th>
                <th className="px-3 py-3 text-right font-semibold">Paid</th>
                <th className="sticky right-0 bg-surface px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((b) => (
                <tr key={b.id} className="border-b border-line align-top last:border-0">
                  <td className="min-w-48 px-4 py-3">
                    <p className="font-semibold leading-snug">{b.title}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      <span className="font-mono">{b.code}</span> · {b.venueName} · {b.city}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <p className="font-medium">{b.customer}</p>
                    {b.phone && <p className="whitespace-nowrap text-xs text-muted">+91 {b.phone}</p>}
                  </td>
                  <td className="px-3 py-3">
                    <p className="whitespace-nowrap text-ink-2">{formatWhen(b.createdAt)}</p>
                    <p className="whitespace-nowrap text-xs text-muted">For {formatWhen(b.startsAt)}</p>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <p className="whitespace-nowrap">{formatINR(b.ticketValue, { free: "Free" })}</p>
                    <p className="whitespace-nowrap text-xs text-muted">{b.fees ? `+ ${formatINR(b.fees)} fees` : "No fees"}</p>
                  </td>
                  <td className="sticky right-0 bg-surface px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <BookingStatusPill status={b.status} />
                      {["confirmed", "requested", "checked_in"].includes(b.status) && (
                        <div className="-ml-3">
                          <RefundButton id={b.id} code={b.code} ticketValue={b.ticketValue} />
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.pages > 1 && (
        <nav className="flex items-center justify-center gap-2 text-sm" aria-label="Pagination">
          {data.page > 1 && (
            <Link href={qs(data.page - 1)} className="rounded-lg border border-line-strong px-3 py-1.5 font-semibold">
              ← Previous
            </Link>
          )}
          <span className="text-muted">
            Page {data.page} of {data.pages}
          </span>
          {data.page < data.pages && (
            <Link href={qs(data.page + 1)} className="rounded-lg border border-line-strong px-3 py-1.5 font-semibold">
              Next →
            </Link>
          )}
        </nav>
      )}
    </AdminPage>
  );
}
