import "server-only";
import { splitPhones, type DiscountRuleInput, type DiscountsView, type MemberTagInput } from "@/contracts";
import { audienceLabel, phoneKey, ruleValueLabel, tagKey, type DiscountRule } from "@/lib/discounts/engine";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import { badRequest, notFound } from "./errors";
import { bumpOpsVersion, isFestival } from "./festival/config";

/**
 * Managing discount rules and member tags. One set of functions for both owners of rules:
 * an organiser (`hostId`) and the platform (`hostId: null`, superadmin). Callers check who is asking.
 *
 * - An organiser's rules cover card payments at their event's food stalls and tickets booked online
 *   for their events. The platform's rules cover tickets booked online, on any listing.
 * - Tags belong to whoever gave them: an organiser never sees or uses another organiser's, or the platform's.
 * - A stall rule changes what staff screens must show, so saving one bumps the event's ops version.
 */
export interface DiscountScope { hostId: string | null; userId: string }

const FNB = "fnb";

async function hostListings(hostId: string) {
  const listings = (await repo.listings.listByHost(hostId)).filter((l) => l.status !== "rejected");
  return Promise.all(
    listings.map(async (l) => ({
      id: l.id,
      title: l.title,
      booths: isFestival(l) ? (await repo.festival.booths.listByListing(l.id, { activeOnly: true })).filter((b) => b.type === FNB).map((b) => ({ id: b.id, name: b.name })) : [],
    })),
  );
}

export async function discountsView(scope: DiscountScope): Promise<DiscountsView> {
  const [rules, tags, counts, listings] = await Promise.all([
    repo.discounts.rules.listByHost(scope.hostId),
    repo.discounts.tags.listByHost(scope.hostId),
    repo.discounts.tags.countByTag(scope.hostId),
    scope.hostId ? hostListings(scope.hostId) : Promise.resolve([]),
  ]);
  const members = new Map<string, { phone: string; name: string | null; tags: string[] }>();
  for (const t of tags) {
    const m = members.get(t.phone) ?? { phone: t.phone, name: null, tags: [] };
    m.name ??= t.name;
    m.tags.push(t.tag);
    members.set(t.phone, m);
  }
  return {
    scope: scope.hostId ? "host" : "platform",
    rules: rules.map((r) => {
      const listing = r.listingId ? listings.find((l) => l.id === r.listingId) : null;
      return {
        id: r.id, name: r.name, active: r.active, target: r.target, listingId: r.listingId, listingTitle: listing?.title ?? null, boothIds: r.boothIds,
        boothNames: (r.boothIds ?? []).map((id) => listing?.booths.find((b) => b.id === id)?.name ?? "A stall that was removed"),
        kind: r.kind, value: r.value, maxDiscount: r.maxDiscount, audience: r.audience, tag: r.tag, members: r.audience === "tag" && r.tag ? counts.get(r.tag) ?? 0 : null,
      };
    }),
    members: [...members.values()].map((m) => ({ ...m, tags: m.tags.sort() })),
    tags: [...new Set([...counts.keys(), ...rules.flatMap((r) => (r.tag ? [r.tag] : []))])].sort(),
    listings,
  };
}

/**
 * Staff screens price stall orders and counter ticket sales from the rules, so a changed rule must reach them
 * before the next sale: every event the rule covers gets a new ops version. A platform rule never applies at a counter.
 */
async function opsRuleChanged(scope: DiscountScope, action: "added" | "changed" | "removed" | "switched on" | "switched off", rule: DiscountRule) {
  if (!rule.hostId) return;
  const listingIds = rule.listingId ? [rule.listingId] : (await repo.listings.listByHost(rule.hostId)).filter(isFestival).map((l) => l.id);
  const summary = `Discount ${action}: ${rule.name} (${ruleValueLabel(rule)}, ${audienceLabel(rule).toLowerCase()})`;
  for (const listingId of listingIds) {
    await bumpOpsVersion(listingId);
    await repo.festival.opsEvents.insert({ id: newId("oe"), listingId, kind: "setup.discount", boothId: null, operatorId: scope.userId, cardId: null, bookingId: null, data: { summary, ruleId: rule.id }, createdAt: new Date().toISOString() });
  }
}

export async function saveDiscountRule(scope: DiscountScope, input: DiscountRuleInput, id?: string, now = new Date()): Promise<DiscountRule> {
  const existing = id ? await repo.discounts.rules.byId(id) : null;
  if (id && (!existing || existing.hostId !== scope.hostId)) throw notFound("That discount rule wasn't found");

  let listingId = input.listingId;
  let boothIds: string[] | null = null;
  if (scope.hostId === null) {
    if (input.target !== "tickets") throw badRequest("Platform rules apply to tickets booked online");
    listingId = null;
  } else {
    if (input.audience === "first_time") throw badRequest("First-time customer rules are set by the platform");
    const listing = listingId ? await repo.listings.byId(listingId) : null;
    if (listingId && (!listing || listing.hostId !== scope.hostId)) throw badRequest("Pick one of your events");
    if (input.target === "stall") {
      if (!listing) throw badRequest("Pick the event whose stalls this rule is for");
      if (!isFestival(listing)) throw badRequest(`${listing.title} has no stalls: tap cards are for multi-day events`);
      if (input.boothIds?.length) {
        const stalls = (await repo.festival.booths.listByListing(listing.id)).filter((b) => b.type === FNB);
        const unknown = input.boothIds.filter((b) => !stalls.some((s) => s.id === b));
        if (unknown.length) throw badRequest("One of the stalls picked isn't a food stall of this event");
        boothIds = [...new Set(input.boothIds)];
      }
    }
  }
  const rule: DiscountRule = {
    id: existing?.id ?? newId("dr"),
    hostId: scope.hostId,
    listingId,
    name: input.name,
    active: input.active,
    target: input.target,
    boothIds,
    kind: input.kind,
    value: input.value,
    maxDiscount: input.kind === "pct" ? input.maxDiscount : null,
    audience: input.audience,
    tag: input.audience === "tag" ? tagKey(input.tag ?? "") : null,
    createdAt: existing?.createdAt ?? now.toISOString(),
  };
  return repo.transaction(async () => {
    if (existing) await repo.discounts.rules.update(rule, now.toISOString());
    else await repo.discounts.rules.insert(rule, scope.userId);
    // An edit that moves the rule to another event changes prices at both.
    if (existing && existing.listingId !== rule.listingId) await opsRuleChanged(scope, "removed", existing);
    await opsRuleChanged(scope, !existing ? "added" : existing.active !== rule.active ? (rule.active ? "switched on" : "switched off") : "changed", rule);
    return rule;
  });
}

export async function deleteDiscountRule(scope: DiscountScope, id: string): Promise<void> {
  const rule = await repo.discounts.rules.byId(id);
  if (!rule || rule.hostId !== scope.hostId) throw notFound("That discount rule wasn't found");
  await repo.transaction(async () => {
    await repo.discounts.rules.remove(id);
    await opsRuleChanged(scope, "removed", rule);
  });
}

/** Give a tag to everyone in the pasted list. Returns how many were new. */
export async function addMemberTags(scope: DiscountScope, input: MemberTagInput, now = new Date()): Promise<{ added: number; already: number }> {
  const tag = tagKey(input.tag);
  const { good } = splitPhones(input.phones);
  let added = 0;
  await repo.transaction(async () => {
    for (const phone of good) {
      // A name only makes sense for one person.
      if (await repo.discounts.tags.add({ hostId: scope.hostId, phone, tag, name: good.length === 1 ? input.name : null, createdAt: now.toISOString() }, scope.userId)) added++;
    }
  });
  return { added, already: good.length - added };
}

export async function removeMemberTag(scope: DiscountScope, phone: string, tag: string): Promise<void> {
  const key = phoneKey(phone);
  if (!key) throw badRequest("That isn't a mobile number");
  await repo.discounts.tags.remove(scope.hostId, key, tagKey(tag));
}
