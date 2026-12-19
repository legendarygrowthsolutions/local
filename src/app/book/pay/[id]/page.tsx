import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { getMyBooking } from "@/services/bookings";
import { or404 } from "@/lib/or404";
import { DummyGateway } from "@/features/booking/dummy-gateway";
import { RazorpayCheckout } from "@/features/booking/razorpay-checkout";
import { config } from "@/lib/config";
import { checkoutScriptUrl } from "@/lib/providers/razorpay";
import { EmptyState } from "@/components/ui/states";
import { PayAtVenueOption } from "@/features/booking/pay-at-venue";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";
import { canPayOnline } from "@/services/gateway-accounts";
import { repo } from "@/repositories";

export const metadata: Metadata = { title: "Payment" };

export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const id = await realId((await params).id, ["bookings"]);
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=/book/pay/${urlId(id)}`);
  const booking = await or404(getMyBooking(user.id, id));
  if (booking.status === "confirmed" || booking.status === "requested") redirect(`/book/done/${urlId(id)}`);
  const provider = config.paymentProvider();
  // Razorpay runs on tonite's account or the host's own; an event whose host has neither can't be paid online yet.
  const hostId = booking.listingId ? ((await repo.listings.byId(booking.listingId))?.hostId ?? null) : booking.venueId ? ((await repo.venues.byId(booking.venueId))?.hostId ?? null) : null;
  if (provider === "razorpay" && (await canPayOnline(hostId))) return <RazorpayCheckout initial={booking} scriptSrc={checkoutScriptUrl()} />;
  if (provider === "test") return <DummyGateway initial={booking} />;
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-5 pt-16">
      <EmptyState title="Online payments are unavailable" body={booking.payAtVenue.allowed ? "We can't take payments online right now, but this host accepts cash at the venue." : "We can't take payments right now. Your spot is held for a few minutes; please try again shortly."} />
      <PayAtVenueOption booking={booking} />
    </main>
  );
}
