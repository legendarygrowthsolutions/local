import Link from "next/link";
import { leaveStaffViewAction } from "@/app/admin/host-view-actions";

/**
 * Shown above the staff portal when a superadmin who isn't on the event's team is working it: as a
 * manager, or (`asStaff`) as one of its staff, with that person's booths and permissions.
 */
export function OpsAdminBar({ listingId, title, asStaff }: { listingId: string; title: string; asStaff?: string | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-ink px-4 py-2 text-sm text-surface">
      {asStaff ? (
        <span>
          Superadmin view of <b>{title}</b> as <b>{asStaff}</b>: their booths and actions. What you do here is real and recorded under your account.
        </span>
      ) : (
        <span>
          Superadmin view of <b>{title}</b>. You have a manager&apos;s access, and what you do here is real.
        </span>
      )}
      <span className="flex items-center gap-4">
        {asStaff && (
          <form action={leaveStaffViewAction.bind(null, listingId)}>
            <button type="submit" className="font-semibold underline underline-offset-2">
              Switch to manager view
            </button>
          </form>
        )}
        <Link href={`/admin/listings?tab=live&id=${encodeURIComponent(listingId)}`} className="font-semibold underline underline-offset-2">
          Back to superadmin
        </Link>
      </span>
    </div>
  );
}
