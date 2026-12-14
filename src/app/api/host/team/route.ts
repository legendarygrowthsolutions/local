import { InviteSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { inviteMember, listTeam, listTeamRoles, teamTargets } from "@/services/host";

export const GET = route(async () => {
  const ctx = await requireHostApi();
  const [items, targets, roles] = await Promise.all([listTeam(ctx), teamTargets(ctx), listTeamRoles(ctx)]);
  return { items, targets, roles };
});

export const POST = route(async (req) => {
  const ctx = await requireHostApi();
  const { phone, name, scope, roleId } = await body(req, InviteSchema);
  return { member: await inviteMember(ctx, phone, name, scope, roleId) };
});
