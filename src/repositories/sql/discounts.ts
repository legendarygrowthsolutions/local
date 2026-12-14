import "server-only";
import { db, dialectName } from "@/db/client";
import type { DiscountRulesTable, MemberTagsTable } from "@/db/tables";
import type { DiscountRule } from "@/lib/discounts/engine";
import type { DiscountsRepository, MemberTag } from "../types";

/** Discount rules and member tags (0022_discounts). Money is rupees here; paise and hundredths of a percent in the table. */

/** How the platform's own tags are keyed in `member_tags.host_id` (a primary-key column can't be null). */
const scope = (hostId: string | null) => hostId ?? "";
const parse = (v: string | null): string[] | null => {
  try {
    const a = v ? JSON.parse(v) : null;
    return Array.isArray(a) && a.length ? a.map(String) : null;
  } catch {
    return null;
  }
};

const ruleToRow = (r: DiscountRule, by: string | null, now: string): DiscountRulesTable => ({
  id: r.id, hostId: r.hostId, listingId: r.listingId, name: r.name, active: r.active ? 1 : 0, target: r.target, boothIds: r.boothIds?.length ? JSON.stringify(r.boothIds) : null,
  kind: r.kind, value: Math.round(r.value * 100), maxDiscount: r.maxDiscount == null ? null : Math.round(r.maxDiscount * 100), audience: r.audience, tag: r.tag,
  createdBy: by, createdAt: r.createdAt, updatedAt: now,
});
const ruleFromRow = (r: DiscountRulesTable): DiscountRule => ({
  id: r.id, hostId: r.hostId ?? null, listingId: r.listingId ?? null, name: r.name, active: Number(r.active) === 1, target: r.target as DiscountRule["target"], boothIds: parse(r.boothIds),
  kind: r.kind as DiscountRule["kind"], value: Number(r.value) / 100, maxDiscount: r.maxDiscount == null ? null : Number(r.maxDiscount) / 100, audience: r.audience as DiscountRule["audience"],
  tag: r.tag ?? null, createdAt: r.createdAt,
});
const tagFromRow = (r: MemberTagsTable): MemberTag => ({ hostId: r.hostId === "" ? null : r.hostId, phone: r.phone, tag: r.tag, name: r.name ?? null, createdAt: r.createdAt });
const sorted = (rows: DiscountRulesTable[]) => rows.map(ruleFromRow).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

export const discountsRepository: DiscountsRepository = {
  rules: {
    byId: async (id) => {
      const r = await db().selectFrom("discountRules").selectAll().where("id", "=", id).executeTakeFirst();
      return r ? ruleFromRow(r) : null;
    },
    listByHost: async (hostId) =>
      sorted(await (hostId === null ? db().selectFrom("discountRules").selectAll().where("hostId", "is", null) : db().selectFrom("discountRules").selectAll().where("hostId", "=", hostId)).execute()),
    forSale: async (hostId) =>
      sorted(await db().selectFrom("discountRules").selectAll().where("active", "=", 1).where((eb) => eb.or([eb("hostId", "=", hostId), eb("hostId", "is", null)])).execute()),
    insert: async (rule, by) => {
      await db().insertInto("discountRules").values(ruleToRow(rule, by, rule.createdAt)).execute();
      return rule;
    },
    update: async (rule, now) => {
      const { id, createdBy, createdAt, ...row } = ruleToRow(rule, null, now);
      void createdBy;
      void createdAt;
      await db().updateTable("discountRules").set(row).where("id", "=", id).execute();
      return rule;
    },
    remove: async (id) => {
      await db().deleteFrom("discountRules").where("id", "=", id).execute();
    },
  },
  tags: {
    listByHost: async (hostId) => (await db().selectFrom("memberTags").selectAll().where("hostId", "=", scope(hostId)).orderBy("createdAt", "desc").execute()).map(tagFromRow),
    forPhone: async (phone, hostId) => {
      const rows = await db().selectFrom("memberTags").select(["hostId", "tag"]).where("phone", "=", phone).where("hostId", "in", hostId ? [hostId, ""] : [""]).execute();
      return { host: rows.filter((r) => r.hostId !== "").map((r) => r.tag), platform: rows.filter((r) => r.hostId === "").map((r) => r.tag) };
    },
    add: async (t, by) => {
      const has = await db().selectFrom("memberTags").select("phone").where("hostId", "=", scope(t.hostId)).where("phone", "=", t.phone).where("tag", "=", t.tag).executeTakeFirst();
      if (has) {
        if (t.name) await db().updateTable("memberTags").set({ name: t.name }).where("hostId", "=", scope(t.hostId)).where("phone", "=", t.phone).execute();
        return false;
      }
      // Insert-unless-there: two callers giving the same tag at once (a pass confirmed while the desk tags the guest)
      // must not fail, because this can run inside a staff request's transaction, where a failed statement aborts it on Postgres.
      const q = db().insertInto("memberTags").values({ hostId: scope(t.hostId), phone: t.phone, tag: t.tag, name: t.name, createdBy: by, createdAt: t.createdAt });
      const res = await (dialectName() === "mysql" ? q.ignore() : q.onConflict((oc) => oc.doNothing())).executeTakeFirst();
      return Number(res?.numInsertedOrUpdatedRows ?? 0) > 0;
    },
    remove: async (hostId, phone, tag) => {
      await db().deleteFrom("memberTags").where("hostId", "=", scope(hostId)).where("phone", "=", phone).where("tag", "=", tag).execute();
    },
    removeGranted: async (hostId, phone, tag, by) => {
      const res = await db().deleteFrom("memberTags").where("hostId", "=", scope(hostId)).where("phone", "=", phone).where("tag", "=", tag).where("createdBy", "=", by).executeTakeFirst();
      return Number(res.numDeletedRows) > 0;
    },
    countByTag: async (hostId) => {
      const rows = await db().selectFrom("memberTags").select((eb) => ["tag", eb.fn.countAll().as("n")]).where("hostId", "=", scope(hostId)).groupBy("tag").execute();
      return new Map(rows.map((r) => [r.tag, Number(r.n)]));
    },
  },
};
