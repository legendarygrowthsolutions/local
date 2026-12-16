import { Suspense } from "react";
import { requireHostPage } from "@/lib/host-session";
import { HostBookings } from "@/components/host/host-bookings";
import { hostSettings } from "@/services/host-settings";
import { hostAccess, hostTargets } from "@/services/host";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Bookings" };

/** The event workspace's bookings: this event only. The layout has already checked the member can open it. */
export default async function EventBookings({ params }: PageProps<"/host/listings/[id]/bookings">) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/bookings`, { perm: "bookings" });
  // Bookings sold elsewhere come in from a sheet: events only, for members who may record bookings.
  const canImport = ctx.perms.has("record") && (await hostTargets(ctx)).listings.some((l) => l.id === id);
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <Suspense>
        <HostBookings access={hostAccess(ctx)} settings={hostSettings(ctx.host)} fixedTarget={id} importHref={canImport ? `/host/listings/${urlId(id)}/bookings/import` : undefined} />
      </Suspense>
    </div>
  );
}
