import { notFound } from "next/navigation";
import { BookingImport } from "@/components/host/booking-import";
import { requireHostPage } from "@/lib/host-session";
import { urlId } from "@/lib/url-id";
import { realId } from "@/lib/url-id-server";
import { hostTargets } from "@/services/host";

export const metadata = { title: "Import bookings" };

/** Bring bookings sold elsewhere into this event from a sheet (services/booking-import). */
export default async function ImportBookingsPage({ params }: PageProps<"/host/listings/[id]/bookings/import">) {
  const id = await realId((await params).id, ["listings"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/bookings/import`, { perm: "record" });
  const listing = (await hostTargets(ctx)).listings.find((l) => l.id === id);
  if (!listing) notFound();
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <BookingImport listingId={id} title={listing.title} bookingsHref={`/host/listings/${urlId(id)}/bookings`} canChangeSettings={ctx.perms.has("settings")} />
    </div>
  );
}
