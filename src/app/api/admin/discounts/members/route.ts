import { MemberTagInputSchema, MemberTagRemoveSchema } from "@/contracts";
import { body, requireAdmin, route } from "@/lib/api/handler";
import { addMemberTags, removeMemberTag } from "@/services/discount-admin";
/** The platform's own rules and member tags: superadmins only. */
async function scope() {
  return { hostId: null, userId: (await requireAdmin()).id };
}

export const POST = route(async (req) => addMemberTags(await scope(), await body(req, MemberTagInputSchema)));

/** Take one tag away from one person. */
export const DELETE = route(async (req) => {
  const { phone, tag } = await body(req, MemberTagRemoveSchema);
  await removeMemberTag(await scope(), phone, tag);
  return { ok: true };
});
