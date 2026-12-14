import { TeamRoleInputSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { deleteTeamRole, updateTeamRole } from "@/services/host";

export const PATCH = route<{ roleId: string }>(async (req, { params }) => {
  const ctx = await requireHostApi();
  return { role: await updateTeamRole(ctx, (await params).roleId, await body(req, TeamRoleInputSchema)) };
});

export const DELETE = route<{ roleId: string }>(async (_req, { params }) => {
  await deleteTeamRole(await requireHostApi(), (await params).roleId);
  return { ok: true };
});
