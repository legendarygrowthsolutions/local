import "server-only";
import { HOST_PERMISSION_INFO, HOST_PERMISSIONS, MANAGER_PERMISSIONS, type Host, type HostMember, type HostPermission, type TeamRole } from "@/contracts";
import { repo } from "@/repositories";
import { ServiceError } from "./errors";
import { hostSettings } from "./host-settings";

/**
 * What a team member may do in the host console (see HOST_PERMISSIONS):
 * - the owner: everything;
 * - a member with a custom role (of this host): that role's permissions;
 * - anyone else: the built-in Manager role, where recording bookings and changing prices still follow
 *   the host's booking settings, exactly as before custom roles existed.
 *
 * Kept apart from ./host so ./host-settings can use it without an import cycle.
 */
export function permissionsFor(host: Pick<Host, "id" | "settings">, member: Pick<HostMember, "role" | "roleId">, role: TeamRole | null): Set<HostPermission> {
  if (member.role === "owner") return new Set(HOST_PERMISSIONS);
  if (member.roleId && role && role.id === member.roleId && role.hostId === host.id) return new Set(role.permissions);
  const s = hostSettings(host);
  const out = new Set<HostPermission>(MANAGER_PERMISSIONS);
  if (s.hostBookings.editBy === "all") out.add("record");
  if (s.hostBookings.priceOverride === "all") out.add("price_override");
  return out;
}

/** The same, loading the member's role. For places that start from a raw membership (the staff portal). */
export async function memberPermissions(host: Pick<Host, "id" | "settings">, member: Pick<HostMember, "role" | "roleId">): Promise<Set<HostPermission>> {
  const role = member.role !== "owner" && member.roleId ? await repo.teamRoles.byId(member.roleId) : null;
  return permissionsFor(host, member, role);
}

export interface WithPermissions {
  perms: ReadonlySet<HostPermission>;
}

export const can = (ctx: WithPermissions, p: HostPermission) => ctx.perms.has(p);

export function assertCan(ctx: WithPermissions, p: HostPermission, message?: string) {
  if (!ctx.perms.has(p)) throw new ServiceError(403, "forbidden", message ?? `Your role doesn't include “${HOST_PERMISSION_INFO[p].label}”. Ask the owner.`);
}

/** At least one of them. */
export function assertCanAny(ctx: WithPermissions, ps: HostPermission[], message?: string) {
  if (!ps.some((p) => ctx.perms.has(p))) throw new ServiceError(403, "forbidden", message ?? `Your role doesn't include “${HOST_PERMISSION_INFO[ps[0]].label}”. Ask the owner.`);
}
