import { z } from "zod";
import { DISCOUNT_AUDIENCES, DISCOUNT_FLAT_MAX, DISCOUNT_KINDS, DISCOUNT_NAME_MAX, DISCOUNT_TARGETS, phoneKey, TAG_MAX, tagKey } from "@/lib/discounts/engine";

/** What an organiser or the superadmin sends to create or change a discount rule. */
export const DiscountRuleInputSchema = z
  .object({
    name: z.string().trim().min(2, "Give the rule a name").max(DISCOUNT_NAME_MAX),
    active: z.boolean().default(true),
    target: z.enum(DISCOUNT_TARGETS),
    /** One event; null = every event (tickets only). */
    listingId: z.string().max(80).nullable().default(null),
    /** Stall rules: the stalls it applies at; null or empty = every food stall. */
    boothIds: z.array(z.string().max(80)).max(200).nullable().default(null),
    kind: z.enum(DISCOUNT_KINDS),
    /** Percent, or rupees. */
    value: z.number().positive("Enter how much to take off").multipleOf(0.01),
    /** Percent rules: the most it can take off, in rupees. */
    maxDiscount: z.number().positive().max(DISCOUNT_FLAT_MAX).multipleOf(0.01).nullable().default(null),
    audience: z.enum(DISCOUNT_AUDIENCES),
    tag: z.string().trim().max(TAG_MAX).nullable().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "pct" && v.value > 100) ctx.addIssue({ code: "custom", path: ["value"], message: "A percentage can't be more than 100" });
    if (v.kind === "flat" && v.value > DISCOUNT_FLAT_MAX) ctx.addIssue({ code: "custom", path: ["value"], message: `At most ₹${DISCOUNT_FLAT_MAX.toLocaleString("en-IN")}` });
    if (v.audience === "tag" && !tagKey(v.tag ?? "")) ctx.addIssue({ code: "custom", path: ["tag"], message: "Pick the member tag this rule is for" });
    if (v.audience === "first_time" && v.target !== "tickets") ctx.addIssue({ code: "custom", path: ["audience"], message: "First-time customers applies to tickets only" });
  });
export type DiscountRuleInput = z.infer<typeof DiscountRuleInputSchema>;

/** Give one tag to one or many people. `phones` is whatever was typed or pasted: numbers separated by commas, spaces or new lines. */
export const MemberTagInputSchema = z
  .object({
    tag: z.string().trim().min(2, "Name the tag").max(TAG_MAX),
    phones: z.string().max(20_000),
    name: z.string().trim().max(80).nullable().default(null),
  })
  .superRefine((v, ctx) => {
    const { good, bad } = splitPhones(v.phones);
    if (!good.length) ctx.addIssue({ code: "custom", path: ["phones"], message: "Enter at least one 10-digit mobile number" });
    if (bad.length) ctx.addIssue({ code: "custom", path: ["phones"], message: `Not a mobile number: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? ` and ${bad.length - 3} more` : ""}` });
    if (good.length > 2000) ctx.addIssue({ code: "custom", path: ["phones"], message: "At most 2,000 numbers at a time" });
  });
export type MemberTagInput = z.infer<typeof MemberTagInputSchema>;

export const MemberTagRemoveSchema = z.object({ phone: z.string().max(20), tag: z.string().max(TAG_MAX) });

/** Pasted numbers → clean 10-digit ones (no repeats) and whatever couldn't be read. "+91 98765 43210" is one number. */
export function splitPhones(text: string): { good: string[]; bad: string[] } {
  const good = new Set<string>();
  const bad: string[] = [];
  for (const raw of text.split(/[\n,;]+/)) {
    const piece = raw.trim();
    if (!piece) continue;
    const key = phoneKey(piece);
    // Several numbers on one line separated only by spaces.
    if (!key || piece.replace(/\D/g, "").length > 12) {
      const parts = piece.split(/\s+/).map((p) => [p, phoneKey(p)] as const);
      if (parts.length > 1 && parts.every(([, k]) => k)) parts.forEach(([, k]) => good.add(k!));
      else bad.push(piece.slice(0, 20));
    } else good.add(key);
  }
  return { good: [...good], bad };
}

export interface DiscountRuleRow {
  id: string; name: string; active: boolean; target: (typeof DISCOUNT_TARGETS)[number]; listingId: string | null; listingTitle: string | null; boothIds: string[] | null; boothNames: string[];
  kind: (typeof DISCOUNT_KINDS)[number]; value: number; maxDiscount: number | null; audience: (typeof DISCOUNT_AUDIENCES)[number]; tag: string | null;
  /** How many people carry the rule's tag right now (tag rules only). */
  members: number | null;
}
export interface MemberRow { phone: string; name: string | null; tags: string[] }
export interface DiscountsView {
  /** "platform" for the superadmin's rules, otherwise the organiser's. */
  scope: "platform" | "host";
  rules: DiscountRuleRow[];
  members: MemberRow[];
  /** Every tag in use (on a person or a rule), as keys. */
  tags: string[];
  /** Events the organiser can pick; `booths` are the food stalls of a multi-day event. Empty for the platform. */
  listings: { id: string; title: string; booths: { id: string; name: string }[] }[];
}
