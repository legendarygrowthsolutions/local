import { Suspense } from "react";
import { requireHostPage } from "@/lib/host-session";
import { HostReports } from "@/components/host/host-reports";
import { repo } from "@/repositories";
import { addDays, daysBetween, fromISO } from "@/lib/time";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Reports" };

/** The event workspace's reports: this event only. */
export default async function EventReports({ params }: PageProps<"/host/listings/[id]/reports">) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/reports`, { perm: "reports" });
  // The event's own dates, so an event that hasn't happened yet doesn't read as zero bookings.
  const days = (await repo.listings.sessions([id])).map((s) => fromISO(s.startsAt).ymd).sort();
  const last = days[days.length - 1];
  // Reports cover a year at most: a long-running listing gets its latest year.
  const eventSpan = last ? { from: daysBetween(days[0], last) > 365 ? addDays(last, -365) : days[0], to: last } : null;
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <Suspense>
        <HostReports money={ctx.perms.has("money")} fixedTarget={id} eventSpan={eventSpan} />
      </Suspense>
    </div>
  );
}
