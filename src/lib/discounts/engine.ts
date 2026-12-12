/**
 * Discount rules: who gets money off, where, and how much. One calculator for the staff device and
 * the server (integer paise inside), so both always agree on the amount.
 *
 * - A rule is a percentage (optionally capped) or a flat amount.
 * - It applies to card payments at food stalls ("stall") or to tickets booked online ("tickets").
 * - Its audience is everyone, people carrying a member tag, or first-time customers (tickets only).
 * - Rules never stack: the single largest discount wins. Ties go to the rule created first, then the
 *   smaller id, so every device picks the same one.
 * - A discount is never more than the bill.
 */
export const DISCOUNT_KINDS = ["pct", "flat"] as const;
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];
export const DISCOUNT_AUDIENCES = ["everyone", "tag", "first_time"] as const;
export type DiscountAudience = (typeof DISCOUNT_AUDIENCES)[number];
export const DISCOUNT_TARGETS = ["stall", "tickets"] as const;
export type DiscountTarget = (typeof DISCOUNT_TARGETS)[number];

export const DISCOUNT_NAME_MAX = 60;
export const DISCOUNT_FLAT_MAX = 100_000;
export const TAG_MAX = 30;

export interface DiscountRule {
  id: string;
  /** The organiser who owns the rule; null = a platform rule set by the superadmin. */
  hostId: string | null;
  /** One event; null = every event of the organiser (or, for a platform rule, every listing). */
  listingId: string | null;
  name: string;
  active: boolean;
  target: DiscountTarget;
  /** Stall rules: the stalls it applies at; null = every food stall of the event. */
  boothIds: string[] | null;
  kind: DiscountKind;
  /** Percent (0–100) or rupees. */
  value: number;
  /** Percent rules: the most it can take off, in rupees; null = no cap. */
  maxDiscount: number | null;
  audience: DiscountAudience;
  /** The member tag, as a key (see `tagKey`), when the audience is "tag". */
  tag: string | null;
  createdAt: string;
}

/** What was taken off, saved with the payment so reports never depend on the rule as it is later. */
export interface AppliedDiscount {
  ruleId: string;
  name: string;
  kind: DiscountKind;
  value: number;
  audience: DiscountAudience;
  tag: string | null;
  /** Rupees. */
  amount: number;
}

export interface DiscountContext {
  target: DiscountTarget;
  listingId: string | null;
  /** The organiser of the listing. */
  hostId: string | null;
  boothId?: string | null;
  /** The customer's member tags (keys) with this organiser, and those given by the platform. */
  hostTags?: Iterable<string>;
  platformTags?: Iterable<string>;
  /** No settled booking before this one. */
  firstTime?: boolean;
}

/** A phone number as member tags are keyed: the last ten digits, or null when it isn't an Indian mobile number. */
export function phoneKey(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "").slice(-10);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** "Prime Member " and "prime  member" are one tag. */
export const tagKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").slice(0, TAG_MAX);
/** A tag as shown: the key with each word capitalised ("vip" reads "VIP"). */
export const tagLabel = (key: string) => key.replace(/\S+/g, (w) => (/^v+ip$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)));

const P = (rupees: number) => Math.round(rupees * 100);

/** What this rule takes off a bill of `subtotal` rupees (0 when the rule is switched off). */
export function ruleAmount(rule: Pick<DiscountRule, "active" | "kind" | "value" | "maxDiscount">, subtotal: number): number {
  const sub = P(subtotal);
  if (!rule.active || sub <= 0 || !(rule.value > 0)) return 0;
  let off = rule.kind === "pct" ? Math.round((sub * Math.min(rule.value, 100)) / 100) : P(rule.value);
  if (rule.kind === "pct" && rule.maxDiscount != null) off = Math.min(off, P(rule.maxDiscount));
  return Math.max(0, Math.min(off, sub)) / 100;
}

/** Does the rule cover this sale and this customer? */
export function ruleApplies(rule: DiscountRule, ctx: DiscountContext): boolean {
  if (!rule.active || rule.target !== ctx.target) return false;
  // An organiser's rule covers that organiser's events only; a platform rule covers tickets everywhere.
  if (rule.hostId !== null && rule.hostId !== ctx.hostId) return false;
  if (rule.hostId === null && rule.target !== "tickets") return false;
  if (rule.listingId !== null && rule.listingId !== ctx.listingId) return false;
  if (rule.target === "stall" && rule.boothIds && !(ctx.boothId && rule.boothIds.includes(ctx.boothId))) return false;
  if (rule.audience === "everyone") return true;
  if (rule.audience === "first_time") return rule.target === "tickets" && ctx.firstTime === true;
  if (!rule.tag) return false;
  for (const t of (rule.hostId === null ? ctx.platformTags : ctx.hostTags) ?? []) if (t === rule.tag) return true;
  return false;
}

/** The one discount to give: the largest; ties to the older rule. Null when nothing applies or nothing would come off. */
export function bestDiscount(rules: DiscountRule[], subtotal: number, ctx: DiscountContext): AppliedDiscount | null {
  let best: { rule: DiscountRule; amount: number } | null = null;
  for (const rule of rules) {
    if (!ruleApplies(rule, ctx)) continue;
    const amount = ruleAmount(rule, subtotal);
    if (amount <= 0) continue;
    const wins = !best || amount > best.amount || (amount === best.amount && (rule.createdAt < best.rule.createdAt || (rule.createdAt === best.rule.createdAt && rule.id < best.rule.id)));
    if (wins) best = { rule, amount };
  }
  return best && { ruleId: best.rule.id, name: best.rule.name, kind: best.rule.kind, value: best.rule.value, audience: best.rule.audience, tag: best.rule.tag, amount: best.amount };
}

/**
 * The ticket rules that apply at the organiser's own ticket counter: theirs, for this event or for all
 * their events. Platform rules are for online bookings only.
 */
export const counterRules = (rules: DiscountRule[], listingId: string, hostId: string): DiscountRule[] =>
  rules.filter((r) => r.active && r.target === "tickets" && r.hostId === hostId && (r.listingId === null || r.listingId === listingId));

/** "10% off, up to ₹200" / "₹50 off". */
export function ruleValueLabel(rule: Pick<DiscountRule, "kind" | "value" | "maxDiscount">): string {
  const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  if (rule.kind === "flat") return `${inr(rule.value)} off`;
  return `${Number(rule.value.toFixed(2))}% off${rule.maxDiscount != null ? `, up to ${inr(rule.maxDiscount)}` : ""}`;
}

/** "Everyone" / "Prime Member members" / "First-time customers". */
export const audienceLabel = (rule: Pick<DiscountRule, "audience" | "tag">) =>
  rule.audience === "everyone" ? "Everyone" : rule.audience === "first_time" ? "First-time customers" : `${tagLabel(rule.tag ?? "")} members`;
