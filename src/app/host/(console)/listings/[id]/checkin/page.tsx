import Link from "next/link";
import { notFound } from "next/navigation";
import { ScanLine } from "lucide-react";
import { requireHostPage } from "@/lib/host-session";
import { repo } from "@/repositories";
import { isFestival } from "@/services/festival/config";
import { PageHead } from "@/components/host/host-shell";
import { CheckInScanner } from "@/components/host/checkin-scanner";
import { Button } from "@/components/ui/button";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Check-in" };

/**
 * The event workspace's scanner: it only accepts this event's tickets. Multi-day events admit per day in
 * the staff portal instead (this scanner would mark the whole booking used), so for those it points there.
 */
export default async function EventCheckIn({ params }: PageProps<"/host/listings/[id]/checkin">) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/checkin`, { perm: "checkin" });
  const listing = await repo.listings.byId(id);
  if (!listing || listing.hostId !== ctx.host.id) notFound();
  if (isFestival(listing))
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6 md:py-8">
        <PageHead title="Check-in" sub="This event lets people in day by day, so the gate works from the staff portal." />
        <div className="flex flex-col items-start gap-4 rounded-[20px] border border-line bg-surface p-5">
          <p className="text-sm text-muted">
            Open the staff portal on the gate device and pick the gate booth. It scans ticket QR codes, checks the day and lets people in. You can open it too: owners and team
            managers don&apos;t need to be added as staff.
          </p>
          <Button asChild>
            <Link href={`/ops/${urlId(id)}`} target="_blank">
              <ScanLine className="size-4" /> Open staff portal
            </Link>
          </Button>
        </div>
      </div>
    );
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 px-4 py-6 md:py-8">
      <PageHead title="Check-in" sub="Scan the QR on the attendee's ticket, or type their booking ID or mobile number. Tickets for your other listings are refused here." />
      <CheckInScanner listingId={id} />
    </div>
  );
}
