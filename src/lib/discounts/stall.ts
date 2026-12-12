import { priceWithGst, type GstSetting } from "@/lib/festival/gst";
import { bestDiscount, type AppliedDiscount, type DiscountRule } from "./engine";

/**
 * A stall bill: the listed prices, less the one discount that applies, then the stall's GST on what
 * is left. The staff screen and the server both call this, so the total shown is the total checked.
 *
 * The screen prices with no member tags (it hasn't seen the card yet). The server does the same to
 * check the screen's total, then prices again with the card holder's tags, which can only lower it.
 */
export function priceStallBill(
  listed: number,
  booth: GstSetting & { id: string },
  rules: DiscountRule[],
  where: { listingId: string; hostId: string },
  hostTags: Iterable<string> = [],
) {
  const discount: AppliedDiscount | null = bestDiscount(rules, listed, { target: "stall", listingId: where.listingId, hostId: where.hostId, boothId: booth.id, hostTags });
  const priced = priceWithGst(Math.round((listed - (discount?.amount ?? 0)) * 100) / 100, booth);
  return { listed, discount, ...priced };
}

/** Stall rules that depend on who is paying: the screen can only promise them "at the tap". */
export const memberRulesAt = (rules: DiscountRule[], boothId: string) =>
  rules.filter((r) => r.active && r.target === "stall" && r.audience === "tag" && (!r.boothIds || r.boothIds.includes(boothId)));
