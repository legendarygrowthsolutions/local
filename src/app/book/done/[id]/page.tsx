import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { getMyBooking } from "@/services/bookings";
import { or404 } from "@/lib/or404";
import { BookingSuccess } from "@/features/booking/booking-success";
import { clubStatus } from "@/services/club";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata: Metadata = { title: "You're booked." };

export default async function DonePage({ params }: { params: Promise<{ id: string }> }) {
  const id = await realId((await params).id, ["bookings"]);
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=/book/done/${urlId(id)}`);
  const booking = await or404(getMyBooking(user.id, id));
  if (booking.status === "held" || booking.status === "pending_payment") redirect(`/book/pay/${urlId(id)}`);
  const { member } = await clubStatus(user.id);
  return <BookingSuccess booking={booking} clubMember={member} />;
}
