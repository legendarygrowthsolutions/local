import { TeamRoleInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { createTeamRole, listTeamRoles } from "@/services/host";

export const GET = route(async () => ({ roles: await listTeamRoles(await requireHostApi()) }));

export const POST = route(async (req) => {
  const ctx = await requireHostApi();
  return { role: await createTeamRole(ctx, await body(req, TeamRoleInputSchema)) };
});
