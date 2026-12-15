import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "./session";
import { resolveOpsContext, type OpsContext } from "@/services/festival/ops-context";
import { ServiceError, unauthorized } from "@/services/errors";
import { loginPath } from "@/lib/login-path";

/** Names the staff member a superadmin is using the portal as (set from the event's Staff tab). Ignored for everyone else. */
export const OPS_AS_COOKIE = "tonite_ops_as";
const asStaffId = async () => (await cookies()).get(OPS_AS_COOKIE)?.value ?? null;

/** The signed-in person's role at this event, or null (signed out, not a festival, or not on its team). */
export async function getOpsContext(listingId: string): Promise<OpsContext | null> {
  const user = await getSessionUser();
  return user ? resolveOpsContext(user, listingId, await asStaffId()) : null;
}

/** For `/api/ops/[listingId]/...` routes: 401 without a session, 403 `not_staff` when they don't work this event. */
export async function requireOpsApi(listingId: string): Promise<OpsContext> {
  const user = await getSessionUser();
  if (!user) throw unauthorized();
  const ctx = await resolveOpsContext(user, listingId, await asStaffId());
  if (!ctx) throw new ServiceError(403, "not_staff", "You're not on the team for this event");
  return ctx;
}

/** For `/ops/[listingId]/...` pages: to login (and back to `path`) when signed out, to the event list when they don't work this event. */
export async function requireOpsPage(listingId: string, path: string): Promise<OpsContext> {
  const user = await getSessionUser();
  if (!user) redirect(loginPath(path));
  const ctx = await resolveOpsContext(user, listingId, await asStaffId());
  if (!ctx) redirect("/ops");
  return ctx;
}
