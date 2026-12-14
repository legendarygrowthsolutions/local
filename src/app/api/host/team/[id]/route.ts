import { MemberPatchSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { requireHostApi } from "@/lib/host-session";
import { removeMember, updateMember } from "@/services/host";

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const ctx = await requireHostApi();
  return { member: await updateMember(ctx, (await params).id, await body(req, MemberPatchSchema)) };
});

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  await removeMember(await requireHostApi(), (await params).id);
  return { ok: true };
});
