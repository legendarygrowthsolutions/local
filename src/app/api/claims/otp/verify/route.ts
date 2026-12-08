import { cookies } from "next/headers";
import { ClaimOtpVerifySchema } from "@/contracts";
import { body, requireUser, route } from "@/lib/api/handler";
import { HOST_COOKIE } from "@/lib/host-session";
import { verifyClaimOtp } from "@/services/claims";

/** Check the code; an approved claim makes the brand the active host in the console. */
export const POST = route(async (req) => {
  const user = await requireUser();
  const { brand, placeId, code } = await body(req, ClaimOtpVerifySchema);
  const r = await verifyClaimOtp(user, brand, placeId, code);
  if (r.approved) (await cookies()).set(HOST_COOKIE, r.hostId, { path: "/", sameSite: "lax", httpOnly: true });
  return { approved: r.approved, status: r.claim.status, notes: r.claim.notes };
});
