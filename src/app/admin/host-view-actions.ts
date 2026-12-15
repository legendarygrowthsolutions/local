"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { HOST_COOKIE } from "@/lib/host-session";
import { OPS_AS_COOKIE } from "@/lib/ops-session";
import { repo } from "@/repositories";

/**
 * Open a host's console (or one of its listings, or the staff portal) as a superadmin. The cookie only
 * names the host; `resolveHostContext` grants owner access when the signed-in account is a superadmin,
 * and re-checks that on every request. `next` must stay inside the host console or the staff portal.
 */
export async function openHostAction(hostId: string, next: string = "/host") {
  const user = await getSessionUser();
  if (!user) redirect("/host/login?next=/admin");
  if (user.role !== "admin") redirect("/");
  if (!(await repo.hosts.byId(hostId))) redirect("/admin/hosts");
  (await cookies()).set(HOST_COOKIE, hostId, { path: "/", sameSite: "lax", httpOnly: true });
  redirect(/^\/(host|ops)(\/[\w\-/]*)?$/.test(next) ? next : "/host");
}

/** Leave a host opened this way: back to the superadmin console, and to the admin's own host (if any) next time. */
export async function leaveHostViewAction() {
  (await cookies()).delete(HOST_COOKIE);
  redirect("/admin/listings");
}

/**
 * Open an event's staff portal as one of its staff: their booths and permissions. Only does anything for
 * a superadmin who isn't on the event's team (`resolveOpsContext` checks that, and that the staff
 * member belongs to the event, on every request).
 */
export async function openAsStaffAction(listingId: string, staffId: string) {
  const user = await getSessionUser();
  if (!user) redirect("/host/login?next=/admin");
  if (user.role !== "admin") redirect("/");
  const staff = await repo.festival.staff.byId(staffId);
  if (!staff || staff.listingId !== listingId || staff.status !== "active") redirect(`/ops/${encodeURIComponent(listingId)}`);
  (await cookies()).set(OPS_AS_COOKIE, staffId, { path: "/", sameSite: "lax", httpOnly: true });
  redirect(`/ops/${encodeURIComponent(listingId)}`);
}

/** Stop using the portal as a staff member: back to the manager's view of the same event. */
export async function leaveStaffViewAction(listingId: string) {
  (await cookies()).delete(OPS_AS_COOKIE);
  redirect(`/ops/${encodeURIComponent(listingId)}`);
}
