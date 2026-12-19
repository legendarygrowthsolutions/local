import Link from "next/link";
import { urlId } from "@/lib/url-id";

/** Above the staff portal for someone on the host's team (owner or a manager with Event tools): the way back to the event in the host console. */
export function OpsConsoleBar({ listingId, title }: { listingId: string; title: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-tint px-4 py-2 text-sm text-brand-ink">
      <span>
        Staff view of <b>{title}</b>
      </span>
      <Link href={`/host/listings/${urlId(listingId)}`} className="font-semibold underline underline-offset-2">
        Back to host console
      </Link>
    </div>
  );
}
