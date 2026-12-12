import "server-only";
import { phoneKey, tagLabel } from "@/lib/discounts/engine";
import { repo } from "@/repositories";
import type { OpsContext } from "./ops-context";

/** The member tag keys a phone number carries with this event's organiser. */
export async function tagKeysFor(ctx: OpsContext, phone: string | null | undefined): Promise<string[]> {
  const key = phoneKey(phone);
  return key ? (await repo.discounts.tags.forPhone(key, ctx.host.id)).host : [];
}

/** The same, as staff see them ("Vip", "Prime Member"), sorted. */
export const tagLabelsFor = async (ctx: OpsContext, phone: string | null | undefined): Promise<string[]> => (await tagKeysFor(ctx, phone)).map(tagLabel).sort();

/** Every tag this organiser uses: on a person, or named by a rule. Staff can give only these. */
export async function knownTags(hostId: string): Promise<string[]> {
  const [counts, rules] = await Promise.all([repo.discounts.tags.countByTag(hostId), repo.discounts.rules.listByHost(hostId)]);
  return [...new Set([...counts.keys(), ...rules.flatMap((r) => (r.tag ? [r.tag] : []))])].sort();
}
