import { ClaimOtpSendSchema } from "@/contracts";
import { body, clientIp, requireUser, route } from "@/lib/api/handler";
import { sendClaimOtp } from "@/services/claims";

/** Send a code to one of the brand's listed mobile numbers. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const { brand, placeId } = await body(req, ClaimOtpSendSchema);
  return sendClaimOtp(user, brand, placeId, clientIp(req));
});
