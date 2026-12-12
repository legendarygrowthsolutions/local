import { MemberTagInputSchema, MemberTagRemoveSchema } from "@/contracts";
import { body, route } from "@/lib/api/handler";
import { addMemberTags, removeMemberTag } from "@/services/discount-admin";
import { requireHostApi } from "@/lib/host-session";
import { assertOperate, assertOwner } from "@/services/host";

/** Discounts cost the organiser money and member lists hold phone numbers: owners only. */
async function scope() {
  const ctx = await requireHostApi();
  assertOperate(ctx);
  assertOwner(ctx);
  return { hostId: ctx.host.id, userId: ctx.user.id };
}

export const POST = route(async (req) => addMemberTags(await scope(), await body(req, MemberTagInputSchema)));

/** Take one tag away from one person. */
export const DELETE = route(async (req) => {
  const { phone, tag } = await body(req, MemberTagRemoveSchema);
  await removeMemberTag(await scope(), phone, tag);
  return { ok: true };
});
