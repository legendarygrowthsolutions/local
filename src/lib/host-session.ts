import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "./session";
import { resolveHostContext, type HostContext } from "@/services/host";
import { unauthorized } from "@/services/errors";
import { ServiceError } from "@/services/errors";
import { canOperate } from "@/services/organiser";
import type { HostPermission } from "@/contracts";
import { loginPath } from "@/lib/login-path";
import { opsEventsFor } from "@/services/festival/ops-context";
import type { User } from "@/contracts";

export const HOST_COOKIE = "tonite_host";

export async function getHostContext(): Promise<HostContext | null> {
  const user = await getSessionUser();
  if (!user) return null;
  return resolveHostContext(user, (await cookies()).get(HOST_COOKIE)?.value);
}

/** For API routes: 401 without a session, 403 without a host membership. */
export async function requireHostApi(): Promise<HostContext> {
  const user = await getSessionUser();
  if (!user) throw unauthorized();
  const ctx = await resolveHostContext(user, (await cookies()).get(HOST_COOKIE)?.value);
  if (!ctx) throw new ServiceError(403, "not_host", "You're not part of a host team");
  return ctx;
}

/**
 * For pages: send people to login / apply / status as appropriate. `owner` is for the account itself
 * (team and roles); `perm` for anything a role can grant. Without access: back to the dashboard.
 */
export async function requireHostPage(path: string, opts: { owner?: boolean; perm?: HostPermission } = {}): Promise<HostContext> {
  const user = await getSessionUser();
  if (!user) redirect(loginPath(path));
  const ctx = await resolveHostContext(user, (await cookies()).get(HOST_COOKIE)?.value);
  if (!ctx) redirect(await noHostLanding(user));
  // A superadmin looking at a host that isn't approved yet: its application is in the admin, not a console.
  if (!canOperate(ctx.host)) redirect(ctx.adminView ? "/admin/hosts" : "/host/apply");
  if (opts.owner && !ctx.isOwner) redirect("/host?denied=1");
  if (opts.perm && !ctx.perms.has(opts.perm)) redirect("/host?denied=1");
  return ctx;
}

/**
 * Where someone with no host console goes: a superadmin picks a host from the admin; event staff go to the
 * staff portal (it opens their event when there is only one); anyone else can apply to host, saying who they are first.
 */
export async function noHostLanding(user: User): Promise<string> {
  if (user.role === "admin") return "/admin/hosts?tab=approved";
  if ((await opsEventsFor(user)).length) return "/ops";
  return user.name ? "/host/apply" : `/onboarding?next=${encodeURIComponent("/host/apply")}`;
}
