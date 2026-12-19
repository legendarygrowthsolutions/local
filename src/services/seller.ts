import "server-only";
import { config } from "@/lib/config";
import { repo } from "@/repositories";
import type { Booking } from "@/contracts";
import { unusable } from "./gateway-accounts";

/**
 * Who sells a ticket when it isn't tonite: a host whose own Razorpay account takes the payment. Buyers (and Razorpay,
 * reviewing that account) must see the host named as the seller wherever money changes hands: the event page, the
 * payment screen and Checkout, the ticket and the confirmation email. Null means tonite collects the money as usual.
 */

/** The host that would take a new payment for its listings in its own account (connected, enabled and usable now). */
export async function directSeller(hostId: string | null | undefined): Promise<string | null> {
  if (!hostId || config.paymentProvider() !== "razorpay") return null;
  const a = await repo.gatewayAccounts.get(hostId);
  if (!a || unusable(a)) return null;
  return (await repo.hosts.byId(hostId))?.brandName ?? null;
}

/**
 * The seller of one booking. Once paid, the account that actually took the money decides (a host can disconnect
 * later; the ticket still says who sold it). Before payment, whoever would take it now.
 */
export async function bookingSeller(b: Pick<Booking, "id" | "listingId" | "venueId" | "status">): Promise<string | null> {
  const paid = (await repo.payments.listByBooking(b.id)).find((p) => p.status === "success" && p.provider === "razorpay");
  if (paid) return paid.gatewayHostId ? ((await repo.hosts.byId(paid.gatewayHostId))?.brandName ?? null) : null;
  if (b.status !== "held" && b.status !== "pending_payment") return null;
  const hostId = b.listingId ? (await repo.listings.byId(b.listingId))?.hostId : b.venueId ? (await repo.venues.byId(b.venueId))?.hostId : null;
  return directSeller(hostId);
}
