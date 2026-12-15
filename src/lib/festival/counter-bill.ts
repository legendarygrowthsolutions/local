import { bestDiscount, ruleAmount, type AppliedDiscount, type DiscountKind, type DiscountRule } from "@/lib/discounts/engine";
import { priceWithGst, type GstPrice, type GstSetting } from "@/lib/festival/gst";

/**
 * A bill at the central food counter: one order across several stalls, priced stall by stall.
 *
 * Each stall's share is priced exactly as that stall would price it on its own (`priceStallBill`):
 * its lines at menu prices, less the one discount that applies there, then its own GST. The bill is
 * the sum. The counter screen and the server both call this, so the total shown is the total checked.
 *
 * A discount typed by hand replaces the rules (discounts never stack). A percentage comes off every
 * stall's share; a rupee amount is split across the stalls by the size of their shares, in whole paise,
 * with the odd paise going to the first stalls in order, so every device splits it the same way.
 */

export const MANUAL_RULE_ID = "manual";

export interface CounterPartInput {
  booth: GstSetting & { id: string };
  /** The stall's lines at menu prices, rupees. */
  listed: number;
}
export interface CounterPartPrice extends GstPrice {
  boothId: string;
  listed: number;
  discount: AppliedDiscount | null;
}
export interface CounterBillPrice {
  parts: CounterPartPrice[];
  listed: number;
  /** Everything taken off, rupees. */
  discount: number;
  gst: number;
  total: number;
}

const P = (rupees: number) => Math.round(rupees * 100);

/** How a rupee discount of `off` paise is shared across shares of `listed` paise each: proportional, whole paise, never more than a share. */
export function splitFlat(off: number, listed: number[]): number[] {
  const sum = listed.reduce((s, n) => s + n, 0);
  const take = Math.max(0, Math.min(Math.round(off), sum));
  if (sum <= 0 || take <= 0) return listed.map(() => 0);
  const shares = listed.map((n) => Math.floor((take * n) / sum));
  let left = take - shares.reduce((s, n) => s + n, 0);
  for (let i = 0; left > 0 && i < shares.length; i++) {
    const room = listed[i] - shares[i];
    const add = Math.min(room, 1);
    shares[i] += add;
    left -= add;
  }
  // Only when a share was already full: give what is left to whoever still has room.
  for (let i = 0; left > 0 && i < shares.length; i++) {
    const add = Math.min(listed[i] - shares[i], left);
    shares[i] += add;
    left -= add;
  }
  return shares;
}

export function priceCounterBill(
  parts: CounterPartInput[],
  rules: DiscountRule[],
  where: { listingId: string; hostId: string },
  opts: { hostTags?: Iterable<string>; manual?: { kind: DiscountKind; value: number; note?: string } | null } = {},
): CounterBillPrice {
  const manual = opts.manual && opts.manual.value > 0 ? opts.manual : null;
  const tags = [...(opts.hostTags ?? [])];
  const flat = manual?.kind === "flat" ? splitFlat(P(manual.value), parts.map((p) => P(p.listed))) : null;
  const priced = parts.map((p, i): CounterPartPrice => {
    let discount: AppliedDiscount | null;
    if (manual) {
      const amount = flat ? flat[i] / 100 : ruleAmount({ active: true, kind: "pct", value: manual.value, maxDiscount: null }, p.listed);
      discount = amount > 0 ? { ruleId: MANUAL_RULE_ID, name: manual.note ? `Discount: ${manual.note}` : "Discount", kind: manual.kind, value: manual.value, audience: "everyone", tag: null, amount } : null;
    } else discount = bestDiscount(rules, p.listed, { target: "stall", listingId: where.listingId, hostId: where.hostId, boothId: p.booth.id, hostTags: tags });
    return { boothId: p.booth.id, listed: p.listed, discount, ...priceWithGst((P(p.listed) - P(discount?.amount ?? 0)) / 100, p.booth) };
  });
  const sum = (f: (p: CounterPartPrice) => number) => priced.reduce((s, p) => s + P(f(p)), 0) / 100;
  return { parts: priced, listed: sum((p) => p.listed), discount: sum((p) => p.discount?.amount ?? 0), gst: sum((p) => p.gst), total: sum((p) => p.total) };
}
