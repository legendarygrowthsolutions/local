import { PublicWalletLookupSchema } from "@/contracts";
import { body, clientIp, route } from "@/lib/api/handler";
import { getSessionUser } from "@/lib/session";
import { festivalGuestInfo, lookupPublicWallet } from "@/services/festival/public-wallet";

/** GET: what the event's wallet page is and how entry works (no personal data). 404 unless a public multi-day event. */
export const GET = route<{ listingId: string }>(async (_req, { params }) => festivalGuestInfo((await params).listingId));

/**
 * POST { phone }: what that number holds at the event. With the login code on, only the signed-in guest's own
 * number (401 signed out, 403 another number). With it off, any number, balances only and rate limited;
 * the signed-in guest's own number always gets the full view. POST keeps the number out of URLs and logs.
 */
export const POST = route<{ listingId: string }>(async (req, { params }) => {
  const { listingId } = await params;
  const { phone } = await body(req, PublicWalletLookupSchema, 1024);
  const me = await getSessionUser();
  return lookupPublicWallet(listingId, phone, { me, ip: clientIp(req) });
});
